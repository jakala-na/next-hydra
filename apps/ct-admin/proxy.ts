export { merchantCenterProxy as proxy } from "@/lib/next-proxy";

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
