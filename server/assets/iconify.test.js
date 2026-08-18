import { describe, it, expect, vi } from "vitest";
import { resolveIconifyAsset, pickBestIcon } from "./iconify.js";

const SEARCH_RESPONSE = {
  icons: [
    "mdi:cart",
    "mdi:shopping-cart",
    "material-symbols:shopping-cart",
    "tabler:shopping-cart",
    "lucide:shopping-cart"
  ],
  total: 5,
  limit: 10,
  start: 0
};

const CART_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M7 4h-2l-3 9h16"/></svg>';

function makeFetchImpl({ searchBody = SEARCH_RESPONSE, svg = CART_SVG } = {}) {
  return vi.fn(async (url) => {
    if (url.includes("/search")) {
      return {
        ok: true,
        status: 200,
        statusText: "OK",
        json: async () => searchBody
      };
    }
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => svg
    };
  });
}

describe("pickBestIcon", () => {
  it("prefers an icon whose name matches all query keywords", () => {
    const best = pickBestIcon(SEARCH_RESPONSE.icons, "shopping cart icon");
    expect(best).toBe("mdi:shopping-cart");
  });

  it("returns undefined for an empty candidate list", () => {
    expect(pickBestIcon([], "shopping cart")).toBeUndefined();
  });
});

describe("resolveIconifyAsset", () => {
  it("resolves 'shopping cart icon' to an Iconify SVG", async () => {
    const fetchImpl = makeFetchImpl();
    const result = await resolveIconifyAsset({
      description: "shopping cart icon",
      fetchImpl
    });

    expect(result.iconifyId).toBe("mdi:shopping-cart");
    expect(result.svg).toContain("<svg");
    expect(result.svg).toBe(CART_SVG);
    expect(result.candidates).toEqual(SEARCH_RESPONSE.icons);

    const [searchCall, svgCall] = fetchImpl.mock.calls;
    expect(searchCall[0]).toContain("api.iconify.design/search");
    expect(searchCall[0]).toContain("query=shopping%20cart");
    expect(svgCall[0]).toBe("https://api.iconify.design/mdi/shopping-cart.svg");
  });

  it("throws when search returns no icons", async () => {
    const fetchImpl = makeFetchImpl({ searchBody: { icons: [], total: 0 } });
    await expect(
      resolveIconifyAsset({ description: "nonexistent thing", fetchImpl })
    ).rejects.toThrow(/no icons found/);
  });

  it("throws when the search request fails", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: "Internal Server Error"
    }));
    await expect(
      resolveIconifyAsset({ description: "cart", fetchImpl })
    ).rejects.toThrow(/Iconify search failed/);
  });

  it("throws when description is empty", async () => {
    await expect(
      resolveIconifyAsset({ description: "  ", fetchImpl: vi.fn() })
    ).rejects.toThrow(/description is required/);
  });
});
