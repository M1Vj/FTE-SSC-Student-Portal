"use client";
import { PaymentImageUpload } from "./payment-image-upload";
import { METHOD_LABELS, type ExtraField, type PaymentMethod } from "@/domain/payments";
import {
  Button,
  Card,
  CheckboxField,
  FormGrid,
  SelectField,
  TextField,
  TextareaField,
} from "@/components/admin/ui";
export function PaymentOptions({
  onImageBusyChange,
  extraFields,
  methods,
  onExtras,
  onMethods,
}: {
  onImageBusyChange: (id: string, busy: boolean) => void;
  extraFields: ExtraField[];
  methods: PaymentMethod[];
  onExtras: (value: ExtraField[]) => void;
  onMethods: (value: PaymentMethod[]) => void;
}) {
  const extraPatch = (index: number, value: Partial<ExtraField>) =>
    onExtras(extraFields.map((f, i) => (i === index ? { ...f, ...value } : f)));
  const methodPatch = (index: number, value: Partial<PaymentMethod>) =>
    onMethods(methods.map((m, i) => (i === index ? { ...m, ...value } : m)));
  return (
    <>
      <Card id="pay-custom-fields" title="Custom fields">
        <div className="pay-admin-stack">
          {extraFields.map((f, index) => (
            <div key={f.id} className="pay-admin-subcard">
              <FormGrid pairs>
                <TextField
                  label="Field label"
                  value={f.label}
                  onChange={(e) => extraPatch(index, { label: e.target.value })}
                  required
                />
                <SelectField
                  label="Field type"
                  value={f.type}
                  onChange={(e) =>
                    extraPatch(index, { type: e.target.value as ExtraField["type"] })
                  }
                >
                  <option value="text">Text</option>
                  <option value="select">Select</option>
                  <option value="checkbox">Checkbox</option>
                </SelectField>
              </FormGrid>
              {f.type === "select" && (
                <TextField
                  label="Choices (comma separated)"
                  defaultValue={f.options.join(", ")}
                  onBlur={(e) =>
                    extraPatch(index, {
                      options: e.target.value
                        .split(",")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    })
                  }
                />
              )}
              <CheckboxField
                className="pay-inline-check"
                label="Required field"
                checked={f.required}
                onChange={(e) => extraPatch(index, { required: e.target.checked })}
              />
              <Button
                className="pay-remove-action"
                variant="danger-ghost"
                onClick={() => onExtras(extraFields.filter((_, i) => i !== index))}
              >
                Remove field
              </Button>
            </div>
          ))}
          <Button
            className="pay-add-action"
            disabled={extraFields.length >= 12}
            onClick={() =>
              onExtras([
                ...extraFields,
                {
                  id: `f-${crypto.randomUUID()}`,
                  label: "",
                  type: "text",
                  required: false,
                  options: [],
                },
              ])
            }
          >
            Add custom field
          </Button>
        </div>
      </Card>
      <Card id="pay-methods" title="Payment methods">
        <div className="pay-admin-stack">
          {methods.map((m, index) => (
            <div key={m.id} className="pay-admin-subcard">
              <FormGrid pairs>
                <SelectField
                  label="Method type"
                  value={m.kind}
                  onChange={(e) =>
                    methodPatch(index, { kind: e.target.value as PaymentMethod["kind"] })
                  }
                >
                  {Object.entries(METHOD_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </SelectField>
                <TextField
                  label="Method label"
                  required
                  value={m.label}
                  onChange={(e) => methodPatch(index, { label: e.target.value })}
                />
                {m.kind !== "cash" && (
                  <>
                    <TextField
                      label="Account name"
                      required
                      value={m.accountName}
                      onChange={(e) => methodPatch(index, { accountName: e.target.value })}
                    />
                    <TextField
                      label="Account number"
                      required
                      value={m.accountNumber}
                      onChange={(e) => methodPatch(index, { accountNumber: e.target.value })}
                    />
                    <PaymentImageUpload
                      kind="qr"
                      value={m.qrUrl}
                      onChange={(qrUrl) => methodPatch(index, { qrUrl })}
                      onBusyChange={onImageBusyChange}
                    />
                  </>
                )}
              </FormGrid>
              <TextareaField
                label="Method instructions"
                value={m.instructions}
                onChange={(e) => methodPatch(index, { instructions: e.target.value })}
              />
              <Button
                className="pay-remove-action"
                variant="danger-ghost"
                onClick={() => onMethods(methods.filter((_, i) => i !== index))}
              >
                Remove method
              </Button>
            </div>
          ))}
          <Button
            className="pay-add-method pay-add-action"
            disabled={methods.length >= 8}
            onClick={() =>
              onMethods([
                ...methods,
                {
                  id: `m-${crypto.randomUUID()}`,
                  kind: "gcash",
                  label: "GCash",
                  accountName: "",
                  accountNumber: "",
                  instructions: "",
                  qrUrl: "",
                },
              ])
            }
          >
            Add payment method
          </Button>
        </div>
      </Card>
    </>
  );
}
