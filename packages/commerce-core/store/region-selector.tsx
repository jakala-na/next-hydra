import { storefrontChoices } from "./request";
import { StoreSelector } from "./store-selector";

export async function StoreRegionSelector() {
  return <StoreSelector configuration={await storefrontChoices()} />;
}
