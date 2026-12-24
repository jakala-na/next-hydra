import { useState } from "react";

import type { AppSDK, AdminFeature } from "./feature";

export function AppConfig({
  sdk,
  features,
}: {
  sdk: AppSDK;
  features: readonly AdminFeature[];
}) {
  const [selected, setSelected] = useState(features[0]?.id);
  return (
    <>
      {features.length > 1 && (
        <nav aria-label="Contentstack Admin">
          {features.map(({ id, label }) => (
            <button
              type="button"
              key={id}
              aria-pressed={selected === id}
              onClick={() => {
                setSelected(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {features.map(({ id, Screen }) => (
        <div key={id} hidden={selected !== id}>
          <Screen sdk={sdk} />
        </div>
      ))}
    </>
  );
}
