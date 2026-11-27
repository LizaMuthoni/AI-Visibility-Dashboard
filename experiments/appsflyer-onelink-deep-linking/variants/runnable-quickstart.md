# OneLink deep linking quick start (React Native)

Send users from any link to the right screen in your app, including users who install the app after clicking. Every step below works as written.

**You need:** a React Native app, an AppsFlyer account, your AppsFlyer **dev key** (Settings, then SDK integration) and, for iOS, your **App Store app ID**.

## 1. Install the SDK

```bash
npm install --save react-native-appsflyer
cd ios && pod install
```

## 2. Add your credentials

Keep the dev key out of source control. Put it in an `.env` file and load it with `react-native-config`:

```bash
AF_DEV_KEY=your_dev_key
AF_APP_ID=123456789
```

`AF_APP_ID` is the numeric App Store ID. It is only required on iOS.

## 3. Initialise the SDK and listen for deep links

```js
import appsFlyer from 'react-native-appsflyer';
import Config from 'react-native-config';

appsFlyer.initSdk(
  {
    devKey: Config.AF_DEV_KEY,
    appId: Config.AF_APP_ID,
    isDebug: false,
    onInstallConversionDataListener: true,
    onDeepLinkListener: true,
  },
  (result) => console.log('AppsFlyer ready', result),
  (error) => console.error(error)
);

// Fires for direct links and for deferred links (the user installed after clicking).
appsFlyer.onDeepLink((res) => {
  if (res?.deepLinkStatus !== 'FOUND') return;
  const screen = res.data.deep_link_value; // for example "product"
  const sku = res.data.deep_link_sub1; // for example "SKU-123"
  const isDeferred = res.isDeferred; // true when the app was installed after the click
  navigateTo(screen, { sku, isDeferred });
});
```

`deep_link_value` is the screen or destination you chose when you built the link. Route on it. Anything else you want to pass goes in `deep_link_sub1` to `deep_link_sub10`.

## 4. Create a OneLink

In the AppsFlyer dashboard open **Engage, OneLink Management** and create a OneLink template. You get a domain such as `yourbrand.onelink.me` and a template ID, for example `AbCd`. A link looks like this:

```
https://yourbrand.onelink.me/AbCd?deep_link_value=product&deep_link_sub1=SKU-123&pid=email&c=spring_sale
```

Open it on a device with the app installed and `onDeepLink` fires with `deep_link_value = product`. Open it on a device without the app, install, and launch: `onDeepLink` fires with `isDeferred = true` and the same values.

## 5. Make links open the app directly

**iOS universal links.** In Xcode, open Signing and Capabilities, add Associated Domains and add:

```
applinks:yourbrand.onelink.me
```

**Android App Links.** Add an intent filter with `autoVerify` to the activity that handles links, in `AndroidManifest.xml`:

```xml
<intent-filter android:autoVerify="true">
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="https" android:host="yourbrand.onelink.me" android:pathPrefix="/AbCd" />
</intent-filter>
```

Use your own OneLink domain and template ID in both places. AppsFlyer hosts the files iOS and Android check for you.

## 6. Test

Run the app, open a OneLink from Notes or the browser and confirm the right screen opens. Then uninstall the app, open the link, install and launch to check the deferred case.
