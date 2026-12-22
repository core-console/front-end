import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Field, FieldLabel, FieldError } from "@/components/ui/field";

export function CreditSettlementDialogFields({
  idPrefix,
  fields,
  errors,
}: {
  idPrefix: "credit" | "return";
  fields: { id: string; label: string; control: ReactNode }[];
  errors: Record<string, string>;
}) {
  return (
    <>
      {fields.map((field) => (
        <Field key={field.id} data-invalid={!!errors[field.id]}>
          <FieldLabel htmlFor={`${idPrefix}-${field.id}`}>
            {field.label}
          </FieldLabel>
          {field.control}
          {errors[field.id] ? (
            <FieldError id={`${idPrefix}-${field.id}-error`}>
              {errors[field.id]}
            </FieldError>
          ) : null}
        </Field>
      ))}
    </>
  );
}

export function CreditSettlementDialogActions({
  busy,
  locked,
  refreshing,
  previewPending,
  rejected,
  pending,
  journalReady,
  reviewVisible,
  previewLabel,
  confirmLabel,
  confirmRef,
  onRefresh,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  locked: boolean;
  refreshing: boolean;
  previewPending: boolean;
  rejected: boolean;
  pending: boolean;
  journalReady: boolean;
  reviewVisible: boolean;
  previewLabel: string;
  confirmLabel: string;
  confirmRef: ComponentProps<typeof Button>["ref"];
  onRefresh: () => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <DialogFooter className="flex-wrap">
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={onRefresh}
      >
        {refreshing ? "Refreshing…" : "Refresh dependencies"}
      </Button>
      <Button type="button" variant="outline" onClick={onClose}>
        {locked ? "Close to recovery" : "Discard draft"}
      </Button>
      <Button type="submit" disabled={busy}>
        {previewPending
          ? "Loading preview…"
          : rejected
            ? "Refresh preview"
            : previewLabel}
      </Button>
      {reviewVisible ? (
        <Button
          ref={confirmRef}
          type="button"
          disabled={busy || !journalReady}
          onClick={onConfirm}
        >
          {pending ? "Confirming…" : confirmLabel}
        </Button>
      ) : null}
    </DialogFooter>
  );
}
