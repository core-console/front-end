import { messages } from "@/lib/i18n";

import { buildResourceReferenceLabels } from "./transaction-list-identity";

const referenceCopy = messages.finance.transactions.history;
const formReferenceCopy = messages.finance.transactions.formReference;
const workflowReferenceIdentityOptions = {
  activeSuffix: referenceCopy.activeSuffix,
  archivedSuffix: referenceCopy.archivedSuffix,
  identitySuffix: referenceCopy.identitySuffix,
  unavailableSuffix: formReferenceCopy.unavailableSuffix,
} as const;

type Reference = { id: string; name: string; status: string };

export function buildWorkflowReferenceLabels(
  references: readonly Reference[],
  resource: "Account" | "Category",
) {
  return buildResourceReferenceLabels(
    references,
    resource,
    workflowReferenceIdentityOptions,
  );
}

export function unavailableWorkflowReferenceLabel(
  label: string,
  resource: "Account" | "Category",
  id: string,
) {
  const identitySuffix = referenceCopy.identitySuffix(resource, id);
  return `${label.includes(identitySuffix) ? label : `${label}${identitySuffix}`}${formReferenceCopy.unavailableSuffix}`;
}
