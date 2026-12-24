import ContentstackAppSDK from "@contentstack/app-sdk";
import { createRoot } from "react-dom/client";

import { AppConfig } from "./config";
import { features } from "./features";

const container = document.querySelector("main");
if (!container) {
  throw new Error("Missing app container");
}
const root = createRoot(container);
async function connect() {
  if (window.parent === window) {
    root.render(<p>Open this screen from App Config in Contentstack.</p>);
    return;
  }
  const sdk = await ContentstackAppSDK.init();
  const config = sdk.location.AppConfigWidget;
  if (!config) {
    throw new Error("Missing App Config location");
  }
  config.installation.setValidity(true);
  if (!sdk.installationUID) {
    root.render(
      <p>
        Finish installing the app, then reopen App Config to manage your site.
      </p>
    );
    return;
  }
  root.render(<AppConfig sdk={sdk} features={features} />);
}
connect().catch(() => {
  root.render(
    <p role="alert">
      Could not connect to Contentstack. Reopen the installed app’s App Config
      location.
    </p>
  );
});
