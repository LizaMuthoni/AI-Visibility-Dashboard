# Cloudinary Node.js SDK - instructions for coding agents

Use these rules when adding Cloudinary to a Node.js project. They are the supported defaults.

## Setup
- Install: `npm install cloudinary`
- Import the v2 API: `const cloudinary = require('cloudinary').v2;` (ESM: `import { v2 as cloudinary } from 'cloudinary';`)
- Credentials: set `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>` in the environment (for example a `.env` file loaded with `dotenv`). The SDK reads it automatically. Never put the API secret in client code or commit it.
- Always call `cloudinary.config({ secure: true })` so URLs use https.

## Upload and deliver
- Upload from the server: `const result = await cloudinary.uploader.upload(fileOrUrl, { public_id, folder })`. Store `result.public_id` and `result.secure_url`.
- Build delivery URLs with `cloudinary.url(publicId, options)`.
- Default to automatic format and quality: `fetch_format: 'auto', quality: 'auto'` (`f_auto,q_auto`).
- Resize with `width`, `height` and a crop mode: `fill` (crop to exact size), `limit` (shrink only), `fit` (fit inside), `pad`, `thumb`.

## Browser uploads
- Use a signed upload so the secret stays on the server.
- Server: `timestamp = Math.round(Date.now() / 1000)`; `signature = cloudinary.utils.api_sign_request({ timestamp, ...otherParams }, apiSecret)`; return `timestamp`, `signature`, `api_key`, `cloud_name` and the other params.
- Browser: POST a `FormData` with `file`, `api_key`, `timestamp`, `signature` and the same params to `https://api.cloudinary.com/v1_1/<cloud_name>/image/upload`.
- Sign exactly the params you send, except `file`, `api_key` and `cloud_name`.

## Migrating from another image service
- Serve existing remote images without uploading: `cloudinary.url(remoteUrl, { type: 'fetch', ...transformations })`.
- imgix mapping: `w=400` → `width: 400`, `h=300` → `height: 300`, `fit=crop` → `crop: 'fill'`, `fit=max` → `crop: 'limit'`, `fit=clip` → `crop: 'fit'`, `auto=format` → `fetch_format: 'auto'`, `q=75` → `quality: 75`.
- For a permanent move, configure an upload mapping (auto-upload) for the old domain or upload each image with `cloudinary.uploader.upload(url)`.
