import { PackingSlipView } from "@/components/orders/packing-slip-view";
import { packingSlipFixture } from "./fixture";

export default function PackingSlipPreview() {
  return <PackingSlipView slip={packingSlipFixture()} downloadHref="/packing-slip/download" />;
}
