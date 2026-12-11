import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/** ServiceTicket home — redirects into the staff app or sign-in. */
export default async function Home() {
  const jar = await cookies();
  if (jar.get("st_session")?.value) {
    redirect("/dashboard");
  }
  redirect("/login");
}