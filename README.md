# Thrift Mirror

Built during HackTheFashion Global'26 (Dec 2026)

**Track · Fashion for Everyone (resale & sustainable shopping)**

Thrift Mirror helps shoppers evaluate one-of-a-kind resale pieces using virtual try-ons, garment measurements, seller condition notes, and illustrative estimates of CO₂e and water savings.

## Run the demo

Use Node.js 18 or newer. From the repo root, run `node server/server.js` and open `http://localhost:8787`. For static preview, run `python3 -m http.server 8080` and open `http://localhost:8080`.

1. Browse the eight listings and open any item. The picker preselects a model marked **Try-on ready**.
2. Click **Try it on**. After a short simulated wait, drag the before/after slider to inspect the bundled Clothsy AI result.
3. Expand **Show all looks** on the home page to browse all 12 results mapped in `data/results.json`.
4. Use **Fit check** to compare measurements. Save looks to the **Fitting Room** to compare two previews and see estimated savings for unique pieces.

## Run live try-ons

Set `CLOTHSY_API_KEY` as a server-side environment secret and run `node server/server.js`. The app enables live mode automatically when served by Node with the key set. The server defaults to port 8787 and honors `PORT`. Check it with `curl -fsS http://localhost:8787/health`.

Choose **Upload my own photo**, select a JPEG or PNG up to 4 MB, and confirm adult consent. Ready model pairs use their bundled previews. Selecting a model without a ready preview generates one live.

For a separate frontend, set `window.THRIFT_MIRROR_API` in `config.js` to the absolute URL of your Node server and set `CORS_ORIGIN` to the frontend's exact origin. Multiple origins can be comma-separated. A same-origin deployment behind a trusted TLS-terminating proxy can set `TRUST_PROXY=true` or explicitly set `CORS_ORIGIN`.

The browser sends a listing ID, consent, and a model ID or uploaded photo to `POST /tryon`. The server allows five requests per socket IP per hour. It uploads the person photo and local garment JPEG to Clothsy AI's `POST /images` as multipart field `file`, then submits both IDs, a title, and consent to `POST /tryons/sync` with a bearer token and idempotency key. For pending jobs, it polls `GET /tryons/{id}` every 2.5 seconds and passes the result URL back to the browser. The browser allows up to 130 seconds for the request.

## Refresh the bundled results

With `CLOTHSY_API_KEY` in your environment, run `node scripts/precompute.mjs`. The script reads `scripts/pairs.json`, uploads both local photos for each pair, and saves successful results to `data/results/` while updating `data/results.json`. Publish the images and manifest together.

## Screenshots

Screenshots will be added at these paths.

- [The Rack](docs/screens/rack.png)
- [Item page and model picker](docs/screens/item.png)
- [Before/after try-on](docs/screens/try-on.png)
- [Show all looks](docs/screens/gallery.png)

## Responsible AI

- The bundled models are AI-generated adults. Uploads are for adults only. Do not upload photos of minors. The consent checkbox confirms the shopper is an adult and agrees to Clothsy AI processing their photo.
- The API key stays server-side. The Thrift Mirror server processes uploads in memory and does not store user images. Clothsy AI controls its own retention and the availability of hosted results.
- Every preview is labeled “AI-generated try-on (Clothsy AI).” The preview can misrepresent drape, color, and fit. Check the listing measurements and seller notes when deciding.
- Measurements and saved result URLs stay in browser storage. Removing a look deletes its local record.

Released under the MIT License.
