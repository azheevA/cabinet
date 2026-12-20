import { ArrowRight } from "lucide-react";
import { Button } from "@/shared/ui";

export function ApproveOfferButton({ onApprove }: { onApprove: () => void }) {
  return (
    <div className="workflow-card__action">
      <Button onClick={onApprove}>Согласовать 9 подобранных позиций <ArrowRight size={16} /></Button>
      <span>Демо-действие: не отправляет подтверждение компании.</span>
    </div>
  );
}
