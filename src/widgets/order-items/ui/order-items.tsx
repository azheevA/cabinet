import { ArrowDownLeft, ArrowUpRight, Clock3, PackageCheck, Search } from "lucide-react";
import type { OrderItem } from "@/entities/order";
import { formatMoney, formatQuantity, formatUnitPrice } from "@/shared/lib/format";
import { Badge } from "@/shared/ui";

function ItemStatus({ status }: { status: OrderItem["status"] }) {
  return status === "matched" ? (
    <Badge tone="green"><PackageCheck size={12} /> Подобран</Badge>
  ) : (
    <Badge tone="amber"><Search size={12} /> Ищем поставщика</Badge>
  );
}

export function OrderItems({ items }: { items: OrderItem[] }) {
  return (
    <>
      <div className="items-table-wrap">
        <table className="items-table">
          <thead>
            <tr>
              <th scope="col">№</th>
              <th scope="col">Ваш запрос</th>
              <th scope="col">Предложение поставщика</th>
              <th scope="col">Количество</th>
              <th scope="col">Цена за ед.</th>
              <th scope="col">Сумма</th>
              <th scope="col">Отгрузка</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr className={item.status === "pending" ? "items-table__pending" : ""} key={item.id}>
                <td className="items-table__number">{String(item.id).padStart(2, "0")}</td>
                <td>
                  <div className="item-name">{item.clientName}</div>
                  <div className="item-caption">Исходная позиция заявки</div>
                </td>
                <td>
                  {item.supplierName ? <div className="item-name">{item.supplierName}</div> : <div className="pending-name">Подбор продолжается</div>}
                  {item.supplierSku ? <div className="item-caption">Артикул {item.supplierSku}</div> : <div className="item-caption">Поставщик ещё не определён</div>}
                </td>
                <td className="nowrap">{formatQuantity(item.quantity, item.unit)}</td>
                <td className="nowrap">{item.unitPriceKopecks === null ? "—" : formatUnitPrice(item.unitPriceKopecks)}</td>
                <td className="items-table__sum nowrap">{item.lineTotalKopecks === null ? "—" : formatMoney(item.lineTotalKopecks)}</td>
                <td>
                  {item.shippingEta ? (
                    <span className="shipping-eta"><Clock3 size={13} />{item.shippingEta}</span>
                  ) : (
                    <span className="item-caption">Срок уточняется</span>
                  )}
                  <div className="item-row-status"><ItemStatus status={item.status} /></div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="items-mobile-list">
        {items.map((item) => (
          <article className={`mobile-item ${item.status === "pending" ? "mobile-item--pending" : ""}`} key={item.id}>
            <div className="mobile-item__top">
              <span className="mobile-item__index">Позиция {String(item.id).padStart(2, "0")}</span>
              <ItemStatus status={item.status} />
            </div>
            <div className="mobile-item__block">
              <span className="mobile-item__label"><ArrowDownLeft size={13} /> Ваш запрос</span>
              <p className="item-name">{item.clientName}</p>
            </div>
            <div className="mobile-item__block mobile-item__block--supplier">
              <span className="mobile-item__label"><ArrowUpRight size={13} /> Предложение поставщика</span>
              <p className={item.supplierName ? "item-name" : "pending-name"}>{item.supplierName ?? "Подбор продолжается"}</p>
              {item.supplierSku ? <span className="item-caption">Артикул {item.supplierSku}</span> : <span className="item-caption">Поставщик ещё не определён</span>}
            </div>
            <div className="mobile-item__facts">
              <div><span>Количество</span><strong>{formatQuantity(item.quantity, item.unit)}</strong></div>
              <div><span>Цена за ед.</span><strong>{item.unitPriceKopecks === null ? "—" : formatUnitPrice(item.unitPriceKopecks)}</strong></div>
              <div><span>Сумма</span><strong>{item.lineTotalKopecks === null ? "—" : formatMoney(item.lineTotalKopecks)}</strong></div>
            </div>
            <div className="mobile-item__shipping"><Clock3 size={14} />{item.shippingEta ?? "Срок отгрузки будет известен после подбора"}</div>
          </article>
        ))}
      </div>
    </>
  );
}
