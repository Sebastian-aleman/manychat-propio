import { NextResponse } from "next/server";
import { clienteAuth } from "@/lib/supabase/servidor";

export async function POST(req: Request) {
  const supabase = await clienteAuth();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/login", req.url), { status: 303 });
}
