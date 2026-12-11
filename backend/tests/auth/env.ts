process.env.DATABASE_URL ??=
  "postgresql://serviceticket:serviceticket@127.0.0.1:5432/serviceticket";
process.env.SESSION_SECRET ??= "s".repeat(32);
