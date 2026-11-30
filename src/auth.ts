import { randomBytes } from "node:crypto";
import NextAuth, { type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { authConfig } from "./auth.config";
import { User } from "./models/user.model";
import prisma from "./lib/db";

async function getUser(email: string): Promise<User | undefined> {
  try {
    const user = await prisma.user.findUnique({
      where: { email },
    });
    return user || undefined;
  } catch (error) {
    console.error("Failed to fetch user:", error);
    throw new Error("Failed to fetch user.");
  }
}

const nextAuth = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(credentials) {
        const parsedCredentials = z
          .object({ email: z.email(), password: z.string().min(6) })
          .safeParse(credentials);

        if (parsedCredentials.success) {
          const { email, password } = parsedCredentials.data;
          const user = await getUser(email);
          if (!user) return null;
          const passwordsMatch = await bcrypt.compare(password, user.password);
          if (passwordsMatch) return user;
        }
        console.log("Invalid credentials");
        return null;
      },
    }),
  ],
});

export const { handlers, signIn, signOut } = nextAuth;

// Single-user mode (JOBSYNC_SINGLE_USER=true): no login. Every request runs
// as one local account, made on first use with the same defaults as a
// sign-up and a random password nobody needs.
const LOCAL_EMAIL = "local@jobsync.local";

async function localSession(): Promise<Session> {
  let user = await prisma.user.findUnique({ where: { email: LOCAL_EMAIL } });
  if (!user) {
    // Imported here: auth.actions imports this file.
    const { signup } = await import("@/actions/auth.actions");
    await signup({
      name: "Me",
      email: LOCAL_EMAIL,
      password: randomBytes(32).toString("hex"),
    });
    // A request racing this one may have made it; either way it exists.
    user = await prisma.user.findUniqueOrThrow({
      where: { email: LOCAL_EMAIL },
    });
  }
  return {
    user: { id: user.id, name: user.name, email: user.email },
    expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
}

type Auth = typeof nextAuth.auth;

// Called with no arguments, auth() returns the session; called with
// arguments, it wraps a handler, which single-user mode leaves alone.
export const auth: Auth =
  process.env.JOBSYNC_SINGLE_USER === "true"
    ? (((...args: unknown[]) =>
        args.length === 0
          ? localSession()
          : (nextAuth.auth as (...a: unknown[]) => unknown)(...args)) as Auth)
    : nextAuth.auth;
