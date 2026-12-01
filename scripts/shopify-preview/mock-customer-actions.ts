"use server";

export async function createCustomerInlineAction(form: FormData) {
  return { customer: { id: "10000000-0000-4000-8000-000000000099", name: String(form.get("name")), phone: String(form.get("phone")) || null } };
}

async function fixtureReadOnly(): Promise<never> {
  throw new Error("Customer profile preview data is read-only.");
}

export { fixtureReadOnly as archiveCustomerAddressAction, fixtureReadOnly as archiveCustomerMeasurementAction,
  fixtureReadOnly as createCustomerAddressAction, fixtureReadOnly as createCustomerMeasurementAction,
  fixtureReadOnly as setDefaultCustomerMeasurementAction, fixtureReadOnly as updateCustomerAction,
  fixtureReadOnly as updateCustomerMeasurementAction };
