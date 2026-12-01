"use server";

export async function createCustomerInlineAction(form: FormData) {
  return { customer: { id: "10000000-0000-4000-8000-000000000099", name: String(form.get("name")), phone: String(form.get("phone")) || null } };
}
