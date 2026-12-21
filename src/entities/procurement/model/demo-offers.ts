import type { ProcurementItem, SupplierOffer } from "./types";

interface AlternativeSeed {
  supplierId: string;
  supplierName: string;
  productName: string;
  sku: string;
  unitPriceKopecks: number;
  availableQuantity: number;
  shippingEta: string;
  validityDays: number;
  recommendation: string;
}

const alternativeSeeds: Record<number, AlternativeSeed[]> = {
  1: [
    {
      supplierId: "training-supplier-north",
      supplierName: "ООО «СнабКомплект»",
      productName: "Труба ПВХ SN4 DN110, 3000 мм — альтернативное исполнение",
      sku: "TRAIN-ALT-001-A",
      unitPriceKopecks: 198000,
      availableQuantity: 12,
      shippingEta: "4–5 рабочих дней",
      validityDays: 5,
      recommendation: "Цена ниже исходного предложения; требуется проверка толщины стенки и сертификата."
    },
    {
      supplierId: "training-supplier-region",
      supplierName: "ООО «РегионСнаб»",
      productName: "Труба канализационная DN110 SN4, 3 м",
      sku: "TRAIN-ALT-001-B",
      unitPriceKopecks: 217000,
      availableQuantity: 80,
      shippingEta: "1–2 рабочих дня",
      validityDays: 3,
      recommendation: "Быстрая отгрузка; стоимость выше исходного предложения."
    }
  ],
  2: [
    {
      supplierId: "training-supplier-north",
      supplierName: "ООО «СнабКомплект»",
      productName: "Труба ПВХ SN4 DN110, 2000 мм",
      sku: "TRAIN-ALT-002-A",
      unitPriceKopecks: 88700,
      availableQuantity: 40,
      shippingEta: "3–4 рабочих дня",
      validityDays: 5,
      recommendation: "Небольшая экономия; проверьте геометрию раструба."
    },
    {
      supplierId: "training-supplier-region",
      supplierName: "ООО «РегионСнаб»",
      productName: "Труба ПВХ для наружной канализации DN110, 2 м",
      sku: "TRAIN-ALT-002-B",
      unitPriceKopecks: 93000,
      availableQuantity: 200,
      shippingEta: "1–2 рабочих дня",
      validityDays: 7,
      recommendation: "Большой остаток и короткий срок; цена выше исходного предложения."
    }
  ],
  3: [
    {
      supplierId: "training-supplier-north",
      supplierName: "ООО «СнабКомплект»",
      productName: "Отвод ПВХ DN110, 45°, SN4",
      sku: "TRAIN-ALT-003-A",
      unitPriceKopecks: 39500,
      availableQuantity: 20,
      shippingEta: "4–6 рабочих дней",
      validityDays: 4,
      recommendation: "Самая низкая цена в учебном сравнении; проверьте совместимость серии."
    },
    {
      supplierId: "training-supplier-region",
      supplierName: "ООО «РегионСнаб»",
      productName: "Отвод канализационный DN110, 45°",
      sku: "TRAIN-ALT-003-B",
      unitPriceKopecks: 43000,
      availableQuantity: 60,
      shippingEta: "2 рабочих дня",
      validityDays: 7,
      recommendation: "Быстрая поставка при небольшой разнице в цене."
    }
  ],
  8: [
    {
      supplierId: "training-supplier-north",
      supplierName: "ООО «СнабКомплект»",
      productName: "Труба ПВХ DN160 SN4, длина 3000 мм",
      sku: "TRAIN-ALT-008-A",
      unitPriceKopecks: 476000,
      availableQuantity: 8,
      shippingEta: "5–6 рабочих дней",
      validityDays: 5,
      recommendation: "Цена ниже; остатка недостаточно для всей позиции из 10 штук."
    },
    {
      supplierId: "training-supplier-region",
      supplierName: "ООО «РегионСнаб»",
      productName: "Труба наружной канализации DN160 SN4, 3 м",
      sku: "TRAIN-ALT-008-B",
      unitPriceKopecks: 505000,
      availableQuantity: 40,
      shippingEta: "2–3 рабочих дня",
      validityDays: 3,
      recommendation: "Достаточный остаток и более короткий срок поставки."
    }
  ]
};

export function buildDemoSupplierOffers(items: ProcurementItem[]): SupplierOffer[] {
  const offers: SupplierOffer[] = [];

  for (const item of items) {
    if (item.status !== "matched" || item.unitPriceKopecks === null || !item.supplierName) continue;

    offers.push({
      id: `source-${item.id}`,
      orderItemId: item.id,
      supplierId: `source-offer-without-supplier-${item.id}`,
      supplierName: "Поставщик не указан",
      productName: item.supplierName,
      supplierSku: item.supplierSku,
      unitPriceKopecks: item.unitPriceKopecks,
      availableQuantity: null,
      minOrderQuantity: null,
      shippingEta: item.shippingEta ?? "Срок уточняется",
      validityDays: null,
      compatibility: "confirmed",
      origin: "request_data",
      recommendation: "Исходное предложение, уже сопоставленное с позицией заявки."
    });

    const seededAlternatives = alternativeSeeds[item.id];
    const alternatives = seededAlternatives
      ? seededAlternatives.map((alternative, index): SupplierOffer => ({
          id: `training-${item.id}-${index + 1}`,
          orderItemId: item.id,
          supplierId: alternative.supplierId,
          supplierName: alternative.supplierName,
          productName: alternative.productName,
          supplierSku: alternative.sku,
          unitPriceKopecks: alternative.unitPriceKopecks,
          availableQuantity: alternative.availableQuantity,
          minOrderQuantity: 1,
          shippingEta: alternative.shippingEta,
          validityDays: alternative.validityDays,
          compatibility: "review_required",
          origin: "training_alternative",
          recommendation: alternative.recommendation
        }))
      : createTrainingAlternativesForItem(item);

    offers.push(...alternatives);
  }

  return offers;
}


export function createTrainingAlternativesForItem(item: ProcurementItem): SupplierOffer[] {
  if (item.status === "pending" || item.unitPriceKopecks === null || item.unitPriceKopecks <= 0) {
    const pendingAlternatives: AlternativeSeed[] = [
      {
        supplierId: "training-supplier-city",
        supplierName: "ООО «ГородСнаб»",
        productName: "Тройник ПВХ для наружной канализации DN160/110, 45°",
        sku: "TRAIN-ALT-010-A",
        unitPriceKopecks: 74500,
        availableQuantity: Math.max(item.quantity, 6),
        shippingEta: "4–5 рабочих дней",
        validityDays: 4,
        recommendation: "Проверить геометрию перехода и соответствие серии SN4 исходному запросу."
      },
      {
        supplierId: "training-supplier-pro",
        supplierName: "ООО «ТехКомплект»",
        productName: "Тройник переходной канализационный DN160 × 110, 45°",
        sku: "TRAIN-ALT-010-B",
        unitPriceKopecks: 82000,
        availableQuantity: Math.max(item.quantity * 2, 10),
        shippingEta: "2–3 рабочих дня",
        validityDays: 6,
        recommendation: "Более короткий срок; перед выбором подтвердить тип соединения и материал."
      }
    ];

    return pendingAlternatives.map((alternative, index) => ({
      id: `training-${item.id}-${index + 1}`,
      orderItemId: item.id,
      supplierId: alternative.supplierId,
      supplierName: alternative.supplierName,
      productName: alternative.productName,
      supplierSku: alternative.sku,
      unitPriceKopecks: alternative.unitPriceKopecks,
      availableQuantity: alternative.availableQuantity,
      minOrderQuantity: 1,
      shippingEta: alternative.shippingEta,
      validityDays: alternative.validityDays,
      compatibility: "review_required",
      origin: "training_alternative",
      recommendation: alternative.recommendation
    }));
  }

  const basePrice = item.unitPriceKopecks;
  const seeds: AlternativeSeed[] = [
    {
      supplierId: "training-supplier-north",
      supplierName: "ООО «СнабКомплект»",
      productName: item.supplierName ?? item.clientName,
      sku: `TRAIN-ALT-${String(item.id).padStart(3, "0")}-A`,
      unitPriceKopecks: Math.max(1, Math.round(basePrice * 0.96)),
      availableQuantity: Math.max(1, item.quantity - 2),
      shippingEta: "4–6 рабочих дней",
      validityDays: 4,
      recommendation: "Предложение на ту же товарную позицию. Сравните цену, наличие и срок поставки; условия учебные."
    },
    {
      supplierId: "training-supplier-region",
      supplierName: "ООО «РегионСнаб»",
      productName: item.supplierName ?? item.clientName,
      sku: `TRAIN-ALT-${String(item.id).padStart(3, "0")}-B`,
      unitPriceKopecks: Math.round(basePrice * 1.04),
      availableQuantity: item.quantity * 3,
      shippingEta: "1–2 рабочих дня",
      validityDays: 3,
      recommendation: "Предложение на ту же товарную позицию с увеличенным остатком и более коротким сроком; условия учебные."
    }
  ];

  return seeds.map((alternative, index) => ({
    id: `training-${item.id}-${index + 1}`,
    orderItemId: item.id,
    supplierId: alternative.supplierId,
    supplierName: alternative.supplierName,
    productName: alternative.productName,
    supplierSku: alternative.sku,
    unitPriceKopecks: alternative.unitPriceKopecks,
    availableQuantity: alternative.availableQuantity,
    minOrderQuantity: 1,
    shippingEta: alternative.shippingEta,
    validityDays: alternative.validityDays,
    compatibility: "review_required",
    origin: "training_alternative",
    recommendation: alternative.recommendation
  }));
}
