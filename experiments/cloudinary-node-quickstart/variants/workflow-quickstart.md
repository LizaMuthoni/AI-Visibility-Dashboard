# Node.js quick start

Get from zero to an uploaded, optimized image in about five minutes, then pick the workflow you're building. Every step runs as written.

**You need:** Node.js 18 or later and a Cloudinary account. Your cloud name, API key and API secret are on the Console dashboard.

## 1. Install the SDK

```bash
npm install cloudinary dotenv
```

## 2. Add your credentials

Create a `.env` file in your project root. Keep it out of source control.

```bash
CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>
```

The SDK reads `CLOUDINARY_URL` automatically. If you prefer separate variables, set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` and pass them to `cloudinary.config()`.

## 3. Upload an image and get an optimized URL

```js
require('dotenv').config();
const cloudinary = require('cloudinary').v2;

// Return https URLs.
cloudinary.config({ secure: true });

async function main() {
  const result = await cloudinary.uploader.upload(
    'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    { public_id: 'quickstart-sample', overwrite: true }
  );
  console.log('Uploaded:', result.secure_url);

  // Automatic format and quality, resized to at most 800px wide.
  const url = cloudinary.url(result.public_id, {
    fetch_format: 'auto',
    quality: 'auto',
    width: 800,
    crop: 'limit',
  });
  console.log('Optimized:', url);
}

main().catch(console.error);
```

## 4. Workflows

### Let users upload from the browser (signed upload)

Your server signs the upload parameters; the browser sends the file straight to Cloudinary. The API secret never leaves your server.

Server (Express):

```js
app.get('/api/upload-signature', (req, res) => {
  const timestamp = Math.round(Date.now() / 1000);
  const params = { timestamp, folder: 'user-uploads' };
  const signature = cloudinary.utils.api_sign_request(params, cloudinary.config().api_secret);
  res.json({ ...params, signature, api_key: cloudinary.config().api_key, cloud_name: cloudinary.config().cloud_name });
});
```

Browser:

```js
const sig = await (await fetch('/api/upload-signature')).json();
const form = new FormData();
form.append('file', fileInput.files[0]);
form.append('api_key', sig.api_key);
form.append('timestamp', sig.timestamp);
form.append('folder', sig.folder);
form.append('signature', sig.signature);
const upload = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloud_name}/image/upload`, { method: 'POST', body: form });
const { secure_url } = await upload.json();
```

Sign exactly the parameters you send (except `file`, `api_key` and `cloud_name`).

### Move from another image CDN

Deliver images from their current location without uploading them first, using `type: 'fetch'`:

```js
cloudinary.url('https://images.example.com/products/shoe.jpg', {
  type: 'fetch',
  width: 400,
  height: 300,
  crop: 'fill',
  fetch_format: 'auto',
  quality: 'auto',
});
```

Common parameter mappings from imgix:

| imgix | Cloudinary |
|---|---|
| `w=400` | `width: 400` (`w_400`) |
| `h=300` | `height: 300` (`h_300`) |
| `fit=crop` | `crop: 'fill'` (`c_fill`) |
| `fit=max` | `crop: 'limit'` (`c_limit`) |
| `fit=clip` | `crop: 'fit'` (`c_fit`) |
| `auto=format` | `fetch_format: 'auto'` (`f_auto`) |
| `q=75` | `quality: 75` (`q_75`) |

To move images into Cloudinary for good, set up an upload mapping (auto-upload) for the old domain, or upload them with `cloudinary.uploader.upload(url)`.
