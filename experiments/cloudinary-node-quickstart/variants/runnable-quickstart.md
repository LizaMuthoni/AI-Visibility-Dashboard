# Node.js quick start

Get from zero to an uploaded, optimized image in about five minutes. Every step below runs as written.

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

Create `index.js`:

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

Run it:

```bash
node index.js
```

You should see two URLs. The second one contains `f_auto,q_auto`, so Cloudinary picks the best format and quality for each browser.

## Next steps

- Upload guide: https://cloudinary.com/documentation/node_image_and_video_upload
- Transformations: https://cloudinary.com/documentation/node_image_manipulation
