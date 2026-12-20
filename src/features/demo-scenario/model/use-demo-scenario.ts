"use client";

import { useState } from "react";
import type { PaymentStatus, ProcessingStatus } from "@/entities/order";

export function useDemoScenario() {
  const [processingStatus, setProcessingStatus] = useState<ProcessingStatus>("MATCHING");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("unpaid");
  const [offerAccepted, setOfferAccepted] = useState(false);

  const currentProcessingStatus = offerAccepted ? "APPROVED" : processingStatus;

  return {
    processingStatus: currentProcessingStatus,
    paymentStatus,
    offerAccepted,
    setProcessingStatus: (value: ProcessingStatus) => {
      setProcessingStatus(value);
      setOfferAccepted(false);
    },
    setPaymentStatus,
    acceptOffer: () => setOfferAccepted(true)
  };
}
