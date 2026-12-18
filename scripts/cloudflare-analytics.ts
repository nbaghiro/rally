// Reads Durable Object usage for one Worker's namespaces from Cloudflare's GraphQL analytics, for
// the hibernation spike. `activeTime` is in microseconds; duration is billed at 128 MB, so GB-s is
// active seconds times 0.125. The fetch function is injected so the dry run can answer from a
// stand-in with the same shapes.
export const API = "https://api.cloudflare.com/client/v4";
export const GB_PER_OBJECT = 0.125;
export const DOLLARS_PER_MILLION_GB_S = 12.5;

export type Usage = {
    namespaceId: string;
    className: string;
    activeSeconds: number;
    cpuSeconds: number;
    gbSeconds: number;
    requests: number;
    inboundMessages: number;
};

type Namespace = { id: string; script: string; class: string };

export const USAGE_QUERY = `query Usage($account: String!, $namespace: String!, $start: Time!, $end: Time!) {
  viewer {
    accounts(filter: { accountTag: $account }) {
      durableObjectsPeriodicGroups(
        limit: 10000
        filter: { namespaceId: $namespace, datetimeMinute_geq: $start, datetimeMinute_leq: $end }
      ) {
        sum { activeTime cpuTime inboundWebsocketMsgCount }
      }
      durableObjectsInvocationsAdaptiveGroups(
        limit: 10000
        filter: { namespaceId: $namespace, datetimeMinute_geq: $start, datetimeMinute_leq: $end }
      ) {
        sum { requests }
      }
    }
  }
}`;

type Periodic = { sum: { activeTime: number; cpuTime: number; inboundWebsocketMsgCount: number } };
type Invocations = { sum: { requests: number } };
type UsageReply = {
    data?: {
        viewer?: {
            accounts?: {
                durableObjectsPeriodicGroups?: Periodic[];
                durableObjectsInvocationsAdaptiveGroups?: Invocations[];
            }[];
        };
    };
    errors?: { message: string }[] | null;
};

export type Analytics = {
    account: string;
    token: string;
    fetch: typeof fetch;
};

async function call<T>(analytics: Analytics, path: string, init: RequestInit = {}): Promise<T> {
    const response = await analytics.fetch(`${API}${path}`, {
        ...init,
        headers: {
            authorization: `Bearer ${analytics.token}`,
            "content-type": "application/json",
        },
    });
    if (!response.ok) throw new Error(`Cloudflare answered ${response.status} for ${path}`);
    return (await response.json()) as T;
}

/** The namespace ids of a Worker's object classes. */
export async function namespaces(
    analytics: Analytics,
    script: string,
): Promise<Map<string, string>> {
    const reply = await call<{ result: Namespace[] }>(
        analytics,
        `/accounts/${analytics.account}/workers/durable_objects/namespaces?per_page=1000`,
    );
    const found = new Map<string, string>();
    for (const namespace of reply.result) {
        if (namespace.script === script) found.set(namespace.class, namespace.id);
    }
    return found;
}

export async function usage(
    analytics: Analytics,
    namespaceId: string,
    className: string,
    window: { start: Date; end: Date },
): Promise<Usage> {
    const reply = await call<UsageReply>(analytics, "/graphql", {
        method: "POST",
        body: JSON.stringify({
            query: USAGE_QUERY,
            variables: {
                account: analytics.account,
                namespace: namespaceId,
                start: window.start.toISOString(),
                end: window.end.toISOString(),
            },
        }),
    });
    if (reply.errors?.length) {
        throw new Error(`Cloudflare analytics: ${reply.errors.map((e) => e.message).join("; ")}`);
    }
    const account = reply.data?.viewer?.accounts?.[0];
    let active = 0;
    let cpu = 0;
    let inbound = 0;
    for (const group of account?.durableObjectsPeriodicGroups ?? []) {
        active += group.sum.activeTime;
        cpu += group.sum.cpuTime;
        inbound += group.sum.inboundWebsocketMsgCount;
    }
    let requests = 0;
    for (const group of account?.durableObjectsInvocationsAdaptiveGroups ?? []) {
        requests += group.sum.requests;
    }
    const activeSeconds = active / 1e6;
    return {
        namespaceId,
        className,
        activeSeconds,
        cpuSeconds: cpu / 1e6,
        gbSeconds: activeSeconds * GB_PER_OBJECT,
        requests,
        inboundMessages: inbound,
    };
}

/**
 * A stand-in for the two Cloudflare calls, answering with the given active and CPU time per class
 * in the same shapes, so the dry run exercises the query and the parsing.
 */
export function analyticsStandIn(
    script: string,
    perClass: Map<string, { activeMicros: number; cpuMicros: number; messages: number }>,
): typeof fetch {
    const ids = new Map([...perClass.keys()].map((name, index) => [`stand-in-${index}`, name]));
    return async (input, init) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/workers/durable_objects/namespaces")) {
            const result = [...ids].map(([id, name]) => ({ id, script, class: name }));
            return Response.json({ success: true, result });
        }
        if (url.pathname.endsWith("/graphql")) {
            const body = JSON.parse(String(init?.body)) as { variables: { namespace: string } };
            const name = ids.get(body.variables.namespace) ?? "";
            const values = perClass.get(name) ?? { activeMicros: 0, cpuMicros: 0, messages: 0 };
            return Response.json({
                data: {
                    viewer: {
                        accounts: [
                            {
                                durableObjectsPeriodicGroups: [
                                    {
                                        sum: {
                                            activeTime: values.activeMicros,
                                            cpuTime: values.cpuMicros,
                                            inboundWebsocketMsgCount: values.messages,
                                        },
                                    },
                                ],
                                durableObjectsInvocationsAdaptiveGroups: [
                                    { sum: { requests: values.messages } },
                                ],
                            },
                        ],
                    },
                },
                errors: null,
            });
        }
        return Response.json({ success: false }, { status: 404 });
    };
}
