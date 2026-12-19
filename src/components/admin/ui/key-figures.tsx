import { HelpTip } from "../help/help-tip";

export type KeyFigureItem = { label: string; value: string; tone?: "danger"; help?: string };

export function KeyFigures({ items }: { items: readonly KeyFigureItem[] }) {
  return (
    <div className="adm-key-figures">
      {items.map((item, index) => (
        <span key={`${item.label}::${index}`} className="adm-key-figures__item">
          <span className="adm-key-figures__label">
            {item.label}
            {item.help ? <HelpTip id={item.help} /> : null}
          </span>
          <strong
            className={
              item.tone === "danger"
                ? "adm-key-figures__value adm-key-figures__danger"
                : "adm-key-figures__value"
            }
          >
            {item.value}
          </strong>
        </span>
      ))}
    </div>
  );
}
