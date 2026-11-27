# OneLink deep linking: quick start and moving from Branch (React Native)

Send users from any link to the right screen in your app, including users who install the app after clicking. This page covers a fresh setup and moving an app that uses Branch today.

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

Route on `deep_link_value`. Extra data goes in `deep_link_sub1` to `deep_link_sub10`.

## 4. Create a OneLink

In the AppsFlyer dashboard open **Engage, OneLink Management** and create a OneLink template. You get a domain such as `yourbrand.onelink.me` and a template ID, for example `AbCd`:

```
https://yourbrand.onelink.me/AbCd?deep_link_value=product&deep_link_sub1=SKU-123&pid=email&c=spring_sale
```

## 5. Make links open the app directly

**iOS universal links.** Add Associated Domains in Xcode and add `applinks:yourbrand.onelink.me`.

**Android App Links.** Add this to the activity that handles links in `AndroidManifest.xml`:

```xml
<intent-filter android:autoVerify="true">
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="https" android:host="yourbrand.onelink.me" android:pathPrefix="/AbCd" />
</intent-filter>
```

## 6. Moving from Branch to OneLink

Do these in order so no link breaks while you switch.

1. **Map your links.** For every Branch link type, pick a `deep_link_value`. A Branch link with `$deeplink_path = product/123` becomes `deep_link_value=product` and `deep_link_sub1=123`.
2. **Create the OneLink template** (step 4) and rebuild your campaign links on the new domain.
3. **Replace the code.** Remove the Branch SDK and its listener:

```bash
npm uninstall react-native-branch
```

Delete the Branch `subscribe` handler and the Branch keys from `Info.plist` and `AndroidManifest.xml`, then add the AppsFlyer `onDeepLink` handler from step 3 in the same place.
4. **Swap the domains.** Remove `applinks:` entries and intent filters for the Branch domain and add the OneLink ones from step 5.
5. **Check deferred deep linking.** Uninstall the app, open a OneLink, install and launch. `onDeepLink` must fire with `isDeferred = true` and the same `deep_link_value`.
6. **Keep old links alive.** Leave Branch links working until your last campaign using them ends, then retire them.
