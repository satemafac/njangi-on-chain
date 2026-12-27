/**
 * The JSON-RPC reads scripts/bootstrap-package.mjs makes, answered from Sui
 * GraphQL. The free JSON-RPC endpoints are gone on both networks (publicnode
 * refuses every mainnet call with -32000 "deprecated", read 2026-12-27), while
 * graphql.<network>.sui.io still serves them.
 *
 * Only the methods and fields that scripts/lib/registry-bootstrap.ts reads are
 * translated, so the decisions there stay the same whichever source answers.
 * Anything unreadable throws: the bootstrap then stops with nothing signed.
 *
 * Node runs this file directly, so it stays erasable TypeScript without
 * imports, like registry-bootstrap.ts.
 */

type Json = Record<string, unknown>;

const OBJECT_FIELDS = `
  address
  owner { __typename ... on AddressOwner { address { address } } }
  previousTransaction { digest }
  asMoveObject { contents { type { repr } json } }
  asMovePackage { typeOrigins { module struct definingId } }`;

const CREATED_FIELDS = `
  pageInfo { hasNextPage endCursor }
  nodes { address idCreated outputState { owner { __typename } } }`;

/** GraphQL's owner union in JSON-RPC's shape. */
function toOwner(owner: unknown): unknown {
  const { __typename: kind, address } = (owner ?? {}) as { __typename?: string; address?: { address?: string } };
  if (kind === 'Immutable') return 'Immutable';
  if (kind === 'AddressOwner') return { AddressOwner: address?.address };
  return kind ? { [kind]: {} } : null;
}

function toObjectResponse(node: unknown): Json {
  // GraphQL answers null for a deleted object too; both mean "not usable".
  if (node === null) return { error: { code: 'notExists' } };
  if (typeof node !== 'object') throw new Error('graphql returned no object field');
  const object = node as {
    address: string;
    owner?: unknown;
    previousTransaction?: { digest?: string } | null;
    asMoveObject?: { contents?: { type?: { repr?: string }; json?: Json } | null } | null;
    asMovePackage?: { typeOrigins?: { module: string; struct: string; definingId: string }[] | null } | null;
  };
  const origins = object.asMovePackage?.typeOrigins;
  return {
    data: {
      objectId: object.address,
      type: object.asMovePackage ? 'package' : object.asMoveObject?.contents?.type?.repr,
      owner: toOwner(object.owner),
      previousTransaction: object.previousTransaction?.digest,
      content: { fields: object.asMoveObject?.contents?.json },
      bcs: origins
        ? {
            dataType: 'package',
            typeOriginTable: origins.map((row) => ({
              module_name: row.module,
              datatype_name: row.struct,
              package: row.definingId,
            })),
          }
        : null,
    },
  };
}

/** An `RpcCall` (registry-bootstrap.ts) backed by the GraphQL endpoint `url`. */
export function graphqlRpcCall(
  url: string,
  fetchImpl: typeof fetch = fetch,
): (method: string, params: unknown[]) => Promise<unknown> {
  async function query<T>(method: string, text: string, variables: Json): Promise<T> {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: text, variables }),
    });
    if (!res.ok) throw new Error(`graphql ${method} http ${res.status}`);
    const body = (await res.json()) as { data?: T | null; errors?: unknown[] };
    // A partial answer counts as a failed read: a missing field could look like "not there".
    if (body.errors?.length || !body.data) {
      throw new Error(`graphql ${method} error: ${JSON.stringify(body.errors ?? body).slice(0, 300)}`);
    }
    return body.data;
  }

  const readObject = async (id: unknown) => {
    const data = await query<{ object: unknown }>(
      'object',
      `query($id: SuiAddress!) { object(address: $id) { ${OBJECT_FIELDS} } }`,
      { id },
    );
    return toObjectResponse(data.object);
  };

  return async (method, params) => {
    switch (method) {
      case 'sui_getObject':
        return readObject(params[0]);

      case 'sui_multiGetObjects':
        return Promise.all((params[0] as string[]).map(readObject));

      case 'suix_getOwnedObjects': {
        const [owner, options] = params as [string, { filter: { StructType: string } }];
        const data = await query<{ address: { objects: { nodes: { address: string }[] } } | null }>(
          'owned objects',
          `query($owner: SuiAddress!, $type: String!) {
             address(address: $owner) { objects(first: 1, filter: { type: $type }) { nodes { address } } }
           }`,
          { owner, type: options.filter.StructType },
        );
        return { data: (data.address?.objects.nodes ?? []).map((node) => ({ data: { objectId: node.address } })) };
      }

      case 'sui_getTransactionBlock': {
        type Changes = {
          pageInfo: { hasNextPage: boolean; endCursor: string | null };
          nodes: { address: string; idCreated: boolean; outputState: { owner?: unknown } | null }[];
        };
        const created: Json[] = [];
        let after: string | null = null;
        do {
          const data: { transaction: { effects: { objectChanges: Changes } | null } | null } = await query(
            'transaction',
            `query($digest: String!, $after: String) {
               transaction(digest: $digest) { effects { objectChanges(first: 50, after: $after) { ${CREATED_FIELDS} } } }
             }`,
            { digest: params[0], after },
          );
          const changes = data.transaction?.effects?.objectChanges;
          if (!changes) throw new Error(`graphql does not serve transaction ${String(params[0])}`);
          for (const change of changes.nodes) {
            if (!change.idCreated || !change.outputState) continue;
            created.push({ owner: toOwner(change.outputState.owner), reference: { objectId: change.address } });
          }
          after = changes.pageInfo.hasNextPage ? changes.pageInfo.endCursor : null;
        } while (after);
        return { effects: { created } };
      }

      case 'suix_queryEvents': {
        const { MoveEventType: type } = params[0] as { MoveEventType: string };
        const data = await query<{
          events: { nodes: { contents: { json: Json } | null }[] };
          serviceConfig: { availableRange: { first: { sequenceNumber: number } | null } };
        }>(
          'events',
          `query($type: String!) {
             events(first: 1, filter: { type: $type }) { nodes { contents { json } } }
             serviceConfig { availableRange(type: "Query", field: "events", filters: ["type"]) { first { sequenceNumber } } }
           }`,
          { type },
        );
        // The first event decides which config is the lineage's, so a node that
        // dropped old events must not pass off a later one, or none, as the answer.
        const first = data.serviceConfig.availableRange.first?.sequenceNumber;
        if (first !== 0) throw new Error(`graphql serves events only from checkpoint ${first ?? 'unknown'}`);
        return { data: data.events.nodes.map((node) => ({ parsedJson: node.contents?.json })) };
      }

      default:
        throw new Error(`${method} has no GraphQL translation`);
    }
  };
}
