import { packingSlipFixture } from "../fixture";

export function GET() {
  return Response.json(packingSlipFixture());
}
