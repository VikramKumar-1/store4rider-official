import { AdminRefundsModule } from "@/modules/admin-orders";

export const metadata = {
  title: "Refund History Logs | Admin",
  description: "View paginated read-only ledger of all processed and pending order refunds.",
};

export default function AdminRefundsPage() {
  return <AdminRefundsModule />;
}
