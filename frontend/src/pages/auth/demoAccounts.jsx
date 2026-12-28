import { useState } from "react";
import { useApp } from "../../state/app.jsx";
import { buttonClass } from "../../components/ui.jsx";

/**
 * One-click sign-in for the demo accounts, so a visitor can see every side of
 * the platform (customer, restaurant, driver, admin) without typing anything.
 */
export default function DemoAccounts({ login, onDone }) {
  const { t } = useApp();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const accounts = [
    { key: "customer", email: "customer@demo.test", label: t("عميل", "Customer") },
    { key: "vendor", email: "vendor@demo.test", label: t("مطعم", "Restaurant") },
    { key: "driver", email: "driver@demo.test", label: t("سواق", "Driver") },
    { key: "admin", email: "admin@demo.test", label: t("إدارة", "Admin") },
  ];

  const enter = async (account) => {
    setBusy(account.key);
    setError(null);
    try {
      const user = await login({ email: account.email, password: "Demo1234" });
      onDone?.(user);
    } catch (e) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant">
        {t("حسابات تجريبية", "Demo accounts")}
      </span>
      <div className="grid grid-cols-2 gap-2">
        {accounts.map((account) => (
          <button
            key={account.key}
            type="button"
            disabled={busy !== null}
            onClick={() => enter(account)}
            className={buttonClass("secondary", "md", "w-full")}
          >
            {busy === account.key ? "…" : account.label}
          </button>
        ))}
      </div>
      {error && <p className="font-body-sm text-body-sm text-error">{error}</p>}
      <p className="font-body-sm text-body-sm text-on-surface-variant">
        {t("كلمة السر: Demo1234 — بيانات تجريبية، مش طلبات حقيقية.", "Password: Demo1234 — sample data, not real orders.")}
      </p>
    </div>
  );
}
