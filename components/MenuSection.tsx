import Link from "next/link";
import type { Menu } from "@/lib/menu";
import DigitalMenuBook from "./DigitalMenuBook";

export default function MenuSection({ menu }: { menu: Menu }) {
  return (
    <section className="sec" id="menu" style={{ paddingTop: 0 }}>
      <div className="wrap">
        <p className="eyebrow rv">The menu</p>
        <h2 className="rv" style={{ maxWidth: "22ch" }}>
          One house cocktail, and a cellar book done <em>properly</em>.
        </h2>
        <p className="lede rv" style={{ marginBottom: 28 }}>
          Open the flipbook to browse cocktails, Ethiopian and imported wines, sparkling selections, spirits, single
          malts, snacks, cold beers, and Friday Happy Hour.
        </p>

        <div className="rv">
          {menu.categories.length ? <DigitalMenuBook categories={menu.categories} variant="embedded" /> : (
            <p role="status">The menu is temporarily unavailable. Please ask our team for the current selection.</p>
          )}
        </div>

        <div className="rv" style={{ marginTop: 28, display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link className="btn solid" href="/visit">
            Reserve for the evening <span className="arw">→</span>
          </Link>
          <Link className="btn" href="/menu">
            Open full-screen flipbook <span className="arw">→</span>
          </Link>
        </div>

        {menu.source === "unavailable" ? (
          <p className="note rv"><b>Menu —</b> the current list is temporarily unavailable.</p>
        ) : (
          <p className="note rv">
            <b>Pricing —</b> all prices are in Ethiopian Birr (ETB) and include 15% VAT &amp; 5% Service Charge.
            Two-column chapters list Shot &amp; Bottle prices (or Full &amp; Half portions); ochre lines note
            Friday Happy Hour.
          </p>
        )}
      </div>
    </section>
  );
}
