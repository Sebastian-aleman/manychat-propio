"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { COOKIE_CUENTA } from "@/lib/panel";

export async function elegirCuenta(formData: FormData): Promise<void> {
  await requerirAdmin();
  const id = Number(formData.get("cuenta"));
  if (Number.isInteger(id) && id > 0) {
    (await cookies()).set(COOKIE_CUENTA, String(id), { httpOnly: true, sameSite: "lax", path: "/panel", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect(String(formData.get("volver") ?? "/panel"));
}
