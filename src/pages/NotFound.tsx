import { Link } from "react-router-dom";
import { EmptyState } from "../components/ui/primitives";

export default function NotFound() {
  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <EmptyState title="This page does not exist" action={<Link to="/inbox" className="text-[13px] text-accent underline underline-offset-2">Go to the maintenance inbox</Link>}>
        Check the address, or use the navigation to find what you need.
      </EmptyState>
    </div>
  );
}
