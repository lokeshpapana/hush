# Cloudflare remote mode

This setup exposes the Hush cloud proxy through a Cloudflare Tunnel. It does not give the model unrestricted browser control: the extension still decides what can be autofilled, and the user must approve any website change.

## 1. Start the guarded proxy

Set an upstream API key and a strong random access token:

```powershell
$env:OPENAI_API_KEY = "replace-me"
$env:HUSH_ACCESS_TOKEN = "generate-a-long-random-token"
$env:HUSH_REQUIRE_CONSENT = "1"
python sidecar/cloud.py
```

The proxy listens only on `127.0.0.1:9137`. It accepts only the five supported intents, limits messages to 64 KiB, and allows 20 requests per connection per minute.

## 2. Create a named tunnel

Install `cloudflared`, authenticate it with your Cloudflare account, and create a tunnel:

```powershell
cloudflared tunnel login
cloudflared tunnel create hush
```

Create a config file based on this example:

```yaml
tunnel: YOUR_TUNNEL_UUID
credentials-file: C:\Users\YOU\.cloudflared\YOUR_TUNNEL_UUID.json

ingress:
  - hostname: hush.example.com
    service: http://127.0.0.1:9137
  - service: http_status:404
```

Create a DNS route and run the tunnel:

```powershell
cloudflared tunnel route dns hush hush.example.com
cloudflared tunnel --config .\cloudflare\config.yml run hush
```

Cloudflare carries WebSocket upgrades over TLS, so the extension endpoint is `wss://hush.example.com`.

## 3. Build the extension for the remote endpoint

For a personal build, configure the endpoint and the same access token before building:

```powershell
$env:VITE_HUSH_SIDECAR_URL = "wss://hush.example.com"
$env:VITE_HUSH_ACCESS_TOKEN = $env:HUSH_ACCESS_TOKEN
cd extension
npm ci
npm run build
```

The build adds the remote origin to the extension CSP. The token is embedded in the extension bundle, so do not publish this bundle or reuse the token for multiple users. Rotate it if the bundle is shared.

## Security boundaries

- Cloud mode requires explicit consent in the extension.
- The proxy redacts common PII and minimizes page context before sending it upstream.
- Only `fill_form`, `reply_chat`, `summarize`, `explain`, and `assist_page` are accepted.
- The model cannot run arbitrary JavaScript, issue arbitrary HTTP requests, submit forms, navigate tabs, or click buttons through this protocol.
- Generated text must be reviewed by the user before sending or submitting.
- Remote mode is not zero-cloud: page context leaves the device after consent.
- For multi-user/public deployment, replace the embedded token approach with Cloudflare Access or a real per-user login/session system before opening it to the internet.
