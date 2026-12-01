import Link from "next/link";

import { getProductionItemPageData } from "@/features/production/queries";
import { ItemWorkflowPanel } from "@/components/production/item-workflow-panel";
import { Button } from "@/components/ui/button";
import { hasPermission } from "@/lib/permissions/roles";

export default async function ProductionItemWorkflowPage({
  params
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  const data = await getProductionItemPageData(itemId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <p className="text-sm font-medium text-muted-foreground">Production / Workflow</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.order ? (
            <Button asChild variant="outline">
              <Link href={`/orders/${data.order.id}`}>Back to order</Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link href="/production">Back to production</Link>
          </Button>
        </div>
      </div>
      <ItemWorkflowPanel {...data} canManageProduction={hasPermission(data.context.membership.role, "production:manage")} variant="page" />
    </div>
  );
}
