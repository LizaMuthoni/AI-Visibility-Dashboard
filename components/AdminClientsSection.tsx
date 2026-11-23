"use client";

import { useState } from "react";
import AdminAccessRequests from "./AdminAccessRequests";
import AdminClientsTable from "./AdminClientsTable";

/** The Clients page body: access requests above the logins table. An invite
 *  creates a login, so the table reloads when one goes out. */
export default function AdminClientsSection() {
  const [tableKey, setTableKey] = useState(0);
  return (
    <div className="space-y-8">
      <AdminAccessRequests onAccountCreated={() => setTableKey((k) => k + 1)} />
      <AdminClientsTable key={tableKey} />
    </div>
  );
}
