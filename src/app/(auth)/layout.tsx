import { redirect } from "next/navigation";

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Single-user mode has no login: the sign-in pages lead to the app.
  if (process.env.JOBSYNC_SINGLE_USER === "true") redirect("/dashboard");
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40">
      {children}
    </main>
  );
}
