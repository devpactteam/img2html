# Deployment walkthrough (Ubuntu 22.04+)

1. Install Node.js 20+ and Nginx:

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs nginx
   ```

2. Create the service user and deploy the app to `/opt/img2html`:

   ```bash
   sudo useradd --system --home /opt/img2html --shell /usr/sbin/nologin img2html
   sudo -u img2html git clone <repo> /opt/img2html
   cd /opt/img2html
   sudo -u img2html npm ci --omit=dev
   sudo -u img2html npx playwright install --with-deps chromium
   sudo -u img2html npm run build
   ```

3. Configure `.env`:

   ```bash
   sudo -u img2html cp .env.example .env
   sudo -u img2html nano .env
   # set at minimum: LLM_API_KEY, NODE_ENV=production, PUBLIC_BASE_URL
   ```

4. Install the systemd unit and Nginx config:

   ```bash
   sudo cp deploy/img2html.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now img2html
   sudo cp deploy/nginx.conf /etc/nginx/sites-available/img2html
   sudo ln -sf /etc/nginx/sites-available/img2html /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```

5. Verify:

   ```bash
   sudo -u img2html npm run doctor
   curl -N http://localhost:8787/api/jobs  # JSON job list
   # open http://img2html.example.com and confirm SSE badges update live
   ```
