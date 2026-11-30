import { randomBytes } from "node:crypto";
import NextAuth, { type Session } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { authConfig } from "./auth.config";
import { User } from "./models/user.model";
import prisma from "./lib/db";
import { createUserWithDefaults } from "./lib/users";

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
// sign-up and a random password nobody needs. Only for a server reachable
// on a private network: anyone who can open it has the whole app.
const LOCAL_EMAIL = "local@jobsync.local";

// One creation at a time: the first page load calls auth() several times
// at once.
let creating: Promise<unknown> | undefined;

async function localUser() {
  const user = await prisma.user.findUnique({ where: { email: LOCAL_EMAIL } });
  if (user) return user;
  creating ??= createUserWithDefaults({
    name: "Me",
    email: LOCAL_EMAIL,
    password: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
  }).finally(() => {
    creating = undefined;
  });
  try {
    await creating;
  } catch (error) {
    // Made meanwhile by another server process: fine. Anything else is not.
    const existing = await prisma.user.findUnique({
      where: { email: LOCAL_EMAIL },
    });
    if (!existing) throw error;
  }
  return prisma.user.findUniqueOrThrow({ where: { email: LOCAL_EMAIL } });
}

async function localSession(): Promise<Session> {
  const user = await localUser();
  return {
    user: { id: user.id, name: user.name, email: user.email },
    expires: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  };
}

type Auth = typeof nextAuth.auth;

// Called with no arguments, auth() returns the session. Called with
// arguments it wraps a handler or reads a request; single-user mode does not
// cover those forms, which nothing in the app uses.
export const auth: Auth =
  process.env.JOBSYNC_SINGLE_USER === "true"
    ? (((...args: unknown[]) =>
        args.length === 0
          ? localSession()
          : (nextAuth.auth as (...a: unknown[]) => unknown)(...args)) as Auth)
    : nextAuth.auth;
