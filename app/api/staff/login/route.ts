import type { NextRequest } from "next/server";
import { readSessionSecret } from "@/lib/api/config";
import { handleStaffSession } from "@/lib/api/http";
import { staffLogin } from "@/lib/api/staff";
import { STAFF_PIN_PERSON_LIMIT, clientIp, guardFor, rateKey, staffPinPersonScope } from "@/lib/rate-limit";
import { getRateLimiter } from "@/lib/store";

export async function POST(request: NextRequest) {
  // Quem erra o PIN muitas vezes, em qualquer restaurante, espera um pouco (como o código da mesa).
  const secret = readSessionSecret(process.env);
  const ip = clientIp(request.headers);
  const guard = guardFor(getRateLimiter(), rateKey("staff-pin", ip, secret));
  // E cada endereço só soma poucos erros por dia contra a mesma pessoa (não mantém ninguém travado).
  const personLimiter = getRateLimiter(STAFF_PIN_PERSON_LIMIT);
  const personGuard = (staffId: string) => guardFor(personLimiter, rateKey(staffPinPersonScope(staffId), ip, secret));
  return handleStaffSession(request, (identity, body, restaurant) =>
    staffLogin(restaurant.store, identity, body, Date.now(), restaurant.id, guard, personGuard),
  );
}
