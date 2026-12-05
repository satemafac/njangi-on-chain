// sui-graphql-transactions.ts — JSON-RPC's queryTransactionBlocks, served by
// Sui GraphQL `transactions(filter: …)`. Only GraphQL lists an address's
// transactions with their history: Sui's fullnodes (gRPC) keep none.
//
// Each page is one GraphQL request for at most 50 transactions (JSON-RPC's own
// page limit), with the parts the options ask for. A nested list longer than
// one GraphQL page (events, object or balance changes, commands) is read to
// its end with follow-up requests. Anything unreadable throws: a failed read
// is never an empty page, which a scan would show as "no circles".

import { postSuiGraphql, SuiGraphqlReadError } from './sui-graphql-reads';
import { moveJsonToRpcParsedJson, toRpcTypeString, type MoveLayout } from './move-json-rpc';
import { assertServedTransactionOptions, type JsonRpcTransactionOptions } from './v2-tx-mapping';
import type { NetworkType } from '@/services/network-config';

/** JSON-RPC's largest page of transactions. */
export const TRANSACTION_PAGE_LIMIT = 50;

/** Sui GraphQL's largest page of a nested list. */
const NESTED_PAGE_SIZE = 50;

/** Follow-up pages read for one nested list before it counts as unreadable (2,500 entries). */
const MAX_NESTED_PAGES = 50;

export interface QueryTransactionBlocksParams {
  filter?: unknown;
  cursor?: string | null;
  limit?: number | null;
  order?: 'ascending' | 'descending' | null;
  options?: JsonRpcTransactionOptions | null;
}

export interface TransactionBlocksPage {
  data: Array<Record<string, unknown>>;
  hasNextPage: boolean;
  nextCursor: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

/** A JSON-RPC transaction filter as Sui GraphQL's TransactionFilter; throws for one GraphQL cannot express exactly. */
function toGraphqlTransactionFilter(filter: unknown): Record<string, unknown> {
  const from = field(filter, 'FromAddress');
  if (isRecord(filter) && Object.keys(filter).length === 1 && typeof from === 'string' && from.trim() !== '') {
    return { sentAddress: from };
  }
  // ToAddress has no exact GraphQL counterpart (affectedAddress also lists what
  // the address sent), and every other filter is unused: serving a near match
  // would hand back transactions the caller never asked for.
  throw new SuiGraphqlReadError(`transaction filter ${JSON.stringify(filter ?? null)} is not served off JSON-RPC`);
}

// ---------------------------------------------------------------------------
// The query
// ---------------------------------------------------------------------------

const EVENT_FIELDS = `sequenceNumber timestamp sender { address } transactionModule { name package { address } } contents { type { repr layout } json bcs }`;
const OBJECT_CHANGE_FIELDS = `address idCreated idDeleted
  inputState { version digest asMoveObject { contents { type { repr } } } }
  outputState { version digest asMovePackage { address }
    owner { __typename ... on AddressOwner { address { address } } ... on ObjectOwner { address { address } } ... on Shared { initialSharedVersion } ... on ConsensusAddressOwner { startVersion address { address } } }
    asMoveObject { contents { type { repr } } } }`;
const BALANCE_CHANGE_FIELDS = `owner { address } coinType { repr } amount`;
const COMMAND_FIELDS = `__typename ... on MoveCallCommand { function { name module { name package { address } } } }`;

const page = (fields: string, args = `first: ${NESTED_PAGE_SIZE}`) =>
  `(${args}) { pageInfo { hasNextPage endCursor } nodes { ${fields} } }`;

/** The selection of one transaction, with what `options` asks for. */
function transactionSelection(options: JsonRpcTransactionOptions): string {
  const effects = [
    'status timestamp checkpoint { sequenceNumber }',
    options.showEffects
      ? 'executionError { message } gasEffects { gasSummary { computationCost storageCost storageRebate nonRefundableStorageFee } }'
      : '',
    options.showEvents ? `events${page(EVENT_FIELDS)}` : '',
    options.showObjectChanges ? `objectChanges${page(OBJECT_CHANGE_FIELDS)}` : '',
    options.showBalanceChanges ? `balanceChanges${page(BALANCE_CHANGE_FIELDS)}` : '',
  ].join(' ');
  const kind = options.showInput
    ? `kind { __typename ... on ProgrammableTransaction { commands${page(COMMAND_FIELDS)} } }`
    : '';
  return `digest sender { address } effects { ${effects} } ${kind}`;
}

/** The follow-up query for the rest of one nested list of transaction `$digest`. */
const NESTED_QUERIES = {
  events: `query ($digest: String!, $after: String) { transaction(digest: $digest) { effects { events${page(EVENT_FIELDS, `first: ${NESTED_PAGE_SIZE}, after: $after`)} } } }`,
  objectChanges: `query ($digest: String!, $after: String) { transaction(digest: $digest) { effects { objectChanges${page(OBJECT_CHANGE_FIELDS, `first: ${NESTED_PAGE_SIZE}, after: $after`)} } } }`,
  balanceChanges: `query ($digest: String!, $after: String) { transaction(digest: $digest) { effects { balanceChanges${page(BALANCE_CHANGE_FIELDS, `first: ${NESTED_PAGE_SIZE}, after: $after`)} } } }`,
  commands: `query ($digest: String!, $after: String) { transaction(digest: $digest) { kind { __typename ... on ProgrammableTransaction { commands${page(COMMAND_FIELDS, `first: ${NESTED_PAGE_SIZE}, after: $after`)} } } } }`,
} as const;
type NestedList = keyof typeof NESTED_QUERIES;

/** The connection a follow-up answer holds, by list. */
function nestedConnection(transaction: unknown, list: NestedList): unknown {
  return list === 'commands' ? field(field(transaction, 'kind'), 'commands') : field(field(transaction, 'effects'), list);
}

/** Every node of a nested list: the first page as given, then the rest read to its end. */
async function wholeNestedList(
  network: NetworkType,
  digest: string,
  list: NestedList,
  connection: unknown,
): Promise<unknown[]> {
  const where = `transaction ${digest} ${list}`;
  const nodes: unknown[] = [];
  let current = connection;
  for (let read = 0; read <= MAX_NESTED_PAGES; read += 1) {
    const pageNodes = field(current, 'nodes');
    const hasNextPage = field(field(current, 'pageInfo'), 'hasNextPage');
    const endCursor = field(field(current, 'pageInfo'), 'endCursor');
    if (!Array.isArray(pageNodes) || typeof hasNextPage !== 'boolean') {
      throw new SuiGraphqlReadError(`${where}: no list`);
    }
    nodes.push(...pageNodes);
    if (!hasNextPage) return nodes;
    if (typeof endCursor !== 'string' || endCursor === '') {
      throw new SuiGraphqlReadError(`${where}: a next page without a cursor`);
    }
    const data = await postSuiGraphql(network, NESTED_QUERIES[list], { digest, after: endCursor });
    current = nestedConnection(data.transaction, list);
  }
  throw new SuiGraphqlReadError(`${where}: more than ${MAX_NESTED_PAGES} pages, not read to the end`);
}

// ---------------------------------------------------------------------------
// One transaction in JSON-RPC's shape
// ---------------------------------------------------------------------------

const numberString = (value: unknown): string | undefined =>
  typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value)) ? String(value) : undefined;

function toEvent(node: unknown, digest: string, where: string): Record<string, unknown> {
  const seq = numberString(field(node, 'sequenceNumber'));
  const timestampMs = Date.parse(String(field(node, 'timestamp')));
  const sender = field(field(node, 'sender'), 'address');
  const emitModule = field(node, 'transactionModule');
  const contents = field(node, 'contents');
  const type = field(field(contents, 'type'), 'repr');
  const layout = field(field(contents, 'type'), 'layout');
  const json = field(contents, 'json');
  if (seq === undefined || typeof sender !== 'string' || typeof type !== 'string' || !isRecord(layout) || json === undefined) {
    throw new SuiGraphqlReadError(`${where}: an event without a readable index, sender, type, layout or json`);
  }
  let parsedJson: Record<string, unknown>;
  try {
    parsedJson = moveJsonToRpcParsedJson(json, layout as unknown as MoveLayout);
  } catch (error) {
    throw new SuiGraphqlReadError(`${where}: event ${seq} could not be read`, { cause: error });
  }
  const bcs = field(contents, 'bcs');
  return {
    id: { txDigest: digest, eventSeq: seq },
    packageId: field(field(emitModule, 'package'), 'address') ?? '',
    transactionModule: field(emitModule, 'name') ?? '',
    sender,
    type: toRpcTypeString(type),
    parsedJson,
    bcs: typeof bcs === 'string' ? bcs : '',
    bcsEncoding: 'base64',
    timestampMs: Number.isFinite(timestampMs) ? String(timestampMs) : undefined,
  };
}

function toOwner(owner: unknown): unknown {
  switch (field(owner, '__typename')) {
    case 'AddressOwner':
      return { AddressOwner: field(field(owner, 'address'), 'address') };
    case 'ObjectOwner':
      return { ObjectOwner: field(field(owner, 'address'), 'address') };
    case 'Shared':
      return { Shared: { initial_shared_version: numberString(field(owner, 'initialSharedVersion')) } };
    case 'Immutable':
      return 'Immutable';
    case 'ConsensusAddressOwner':
      return {
        ConsensusAddressOwner: {
          start_version: numberString(field(owner, 'startVersion')),
          owner: field(field(owner, 'address'), 'address'),
        },
      };
    default:
      return null;
  }
}

function toObjectChange(node: unknown, sender: string): Record<string, unknown> | null {
  const objectId = field(node, 'address');
  const input = field(node, 'inputState');
  const output = field(node, 'outputState');
  const typeOf = (state: unknown) => {
    const repr = field(field(field(field(state, 'asMoveObject'), 'contents'), 'type'), 'repr');
    return typeof repr === 'string' ? toRpcTypeString(repr) : undefined;
  };
  if (field(node, 'idCreated') === true && isRecord(field(output, 'asMovePackage'))) {
    return { type: 'published', packageId: objectId, version: numberString(field(output, 'version')), digest: field(output, 'digest') };
  }
  if (field(node, 'idCreated') === true) {
    return {
      type: 'created',
      sender,
      owner: toOwner(field(output, 'owner')),
      objectType: typeOf(output),
      objectId,
      version: numberString(field(output, 'version')),
      digest: field(output, 'digest'),
    };
  }
  if (field(node, 'idDeleted') === true) {
    return { type: 'deleted', sender, objectType: typeOf(input), objectId, version: numberString(field(input, 'version')) };
  }
  if (!isRecord(output)) {
    return { type: 'wrapped', sender, objectType: typeOf(input), objectId, version: numberString(field(input, 'version')) };
  }
  if (!isRecord(field(output, 'asMoveObject'))) return null; // a package write that is not a publish
  return {
    type: 'mutated',
    sender,
    owner: toOwner(field(output, 'owner')),
    objectType: typeOf(output),
    objectId,
    version: numberString(field(output, 'version')),
    previousVersion: numberString(field(input, 'version')),
    digest: field(output, 'digest'),
  };
}

function toCommand(node: unknown): Record<string, unknown> {
  const typename = field(node, '__typename');
  if (typename === 'MoveCallCommand') {
    const fn = field(node, 'function');
    const mod = field(fn, 'module');
    return {
      MoveCall: {
        package: field(field(mod, 'package'), 'address'),
        module: field(mod, 'name'),
        function: field(fn, 'name'),
      },
    };
  }
  const kind = typeof typename === 'string' ? typename.replace(/Command$/, '') : 'Unknown';
  return { [kind || 'Unknown']: null };
}

async function toTransactionBlock(
  network: NetworkType,
  node: unknown,
  options: JsonRpcTransactionOptions,
  where: string,
): Promise<Record<string, unknown>> {
  const digest = field(node, 'digest');
  const sender = field(field(node, 'sender'), 'address');
  const effects = field(node, 'effects');
  const status = field(effects, 'status');
  if (typeof digest !== 'string' || typeof sender !== 'string' || (status !== 'SUCCESS' && status !== 'FAILURE')) {
    throw new SuiGraphqlReadError(`${where}: a transaction without a readable digest, sender or status`);
  }
  const at = `${where}, transaction ${digest}`;
  const timestampMs = Date.parse(String(field(effects, 'timestamp')));
  const response: Record<string, unknown> = {
    digest,
    timestampMs: Number.isFinite(timestampMs) ? String(timestampMs) : undefined,
    checkpoint: numberString(field(field(effects, 'checkpoint'), 'sequenceNumber')),
  };

  if (options.showEffects) {
    const gas = field(field(effects, 'gasEffects'), 'gasSummary');
    const gasUsed = {
      computationCost: numberString(field(gas, 'computationCost')),
      storageCost: numberString(field(gas, 'storageCost')),
      storageRebate: numberString(field(gas, 'storageRebate')),
      nonRefundableStorageFee: numberString(field(gas, 'nonRefundableStorageFee')),
    };
    if (Object.values(gasUsed).some((value) => value === undefined)) {
      throw new SuiGraphqlReadError(`${at}: no readable gas summary`);
    }
    const message = field(field(effects, 'executionError'), 'message');
    response.effects = {
      // The failure text is GraphQL's, not JSON-RPC's MoveAbort(...) rendering.
      status: status === 'SUCCESS' ? { status: 'success' } : { status: 'failure', error: typeof message === 'string' ? message : 'failed' },
      transactionDigest: digest,
      gasUsed,
    };
  }
  if (options.showEvents) {
    const nodes = await wholeNestedList(network, digest, 'events', field(effects, 'events'));
    response.events = nodes.map((event) => toEvent(event, digest, at));
  }
  if (options.showObjectChanges) {
    const nodes = await wholeNestedList(network, digest, 'objectChanges', field(effects, 'objectChanges'));
    response.objectChanges = nodes
      .map((change) => toObjectChange(change, sender))
      .filter((change): change is Record<string, unknown> => change !== null);
  }
  if (options.showBalanceChanges) {
    const nodes = await wholeNestedList(network, digest, 'balanceChanges', field(effects, 'balanceChanges'));
    response.balanceChanges = nodes.map((change) => {
      const owner = field(field(change, 'owner'), 'address');
      const coinType = field(field(change, 'coinType'), 'repr');
      const amount = numberString(field(change, 'amount'));
      if (typeof owner !== 'string' || typeof coinType !== 'string' || amount === undefined) {
        throw new SuiGraphqlReadError(`${at}: a balance change without a readable owner, coin type or amount`);
      }
      return { owner: { AddressOwner: owner }, coinType: toRpcTypeString(coinType), amount };
    });
  }
  if (options.showInput) {
    // The sender and the commands; never the inputs (see toJsonRpcTransactionCommands in v2-tx-mapping.ts).
    const kind = field(node, 'kind');
    const kindName = field(kind, '__typename');
    if (typeof kindName !== 'string') throw new SuiGraphqlReadError(`${at}: no readable transaction kind`);
    response.transaction =
      kindName === 'ProgrammableTransaction'
        ? {
            data: {
              sender,
              transaction: {
                kind: 'ProgrammableTransaction',
                transactions: (await wholeNestedList(network, digest, 'commands', field(kind, 'commands'))).map(toCommand),
              },
            },
          }
        : { data: { sender, transaction: { kind: kindName.replace(/Transaction$/, '') } } };
  }
  return response;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/**
 * One page of JSON-RPC's queryTransactionBlocks, read from Sui GraphQL.
 * `filter` must be `{ FromAddress }`. Pages hold at most 50 transactions, as
 * JSON-RPC's do; `order: 'descending'` lists the newest first, and the default
 * is ascending, as in JSON-RPC. `nextCursor` is GraphQL's own cursor: pass it
 * back as `cursor` for the next page. Throws when the page cannot be read.
 */
export async function queryTransactionBlocksViaGraphql(
  network: NetworkType,
  params: QueryTransactionBlocksParams,
): Promise<TransactionBlocksPage> {
  const options = params.options ?? {};
  assertServedTransactionOptions(options);
  const filter = toGraphqlTransactionFilter(params.filter);
  const limit = params.limit ?? TRANSACTION_PAGE_LIMIT;
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new SuiGraphqlReadError(`transaction page limit ${String(limit)} is not a positive integer`);
  }
  const size = Math.min(limit, TRANSACTION_PAGE_LIMIT);
  const descending = params.order === 'descending';
  const cursor = params.cursor ?? null;
  // GraphQL lists oldest first: the newest come from the end (last/before).
  const query = `query ($filter: TransactionFilter, $size: Int, $cursor: String) {
  transactions(filter: $filter, ${descending ? 'last: $size, before: $cursor' : 'first: $size, after: $cursor'}) {
    pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
    nodes { ${transactionSelection(options)} }
  }
}`;
  const where = `transactions(${JSON.stringify(filter)})`;
  const data = await postSuiGraphql(network, query, { filter, size, cursor });
  const connection = data.transactions;
  const nodes = field(connection, 'nodes');
  const pageInfo = field(connection, 'pageInfo');
  const more = field(pageInfo, descending ? 'hasPreviousPage' : 'hasNextPage');
  const next = field(pageInfo, descending ? 'startCursor' : 'endCursor');
  if (!Array.isArray(nodes) || typeof more !== 'boolean') {
    throw new SuiGraphqlReadError(`${where}: no transaction list`);
  }
  if (more && (typeof next !== 'string' || next === '' || next === cursor)) {
    throw new SuiGraphqlReadError(`${where}: a next page without a new cursor`);
  }
  const ordered = descending ? [...nodes].reverse() : nodes;
  const transactions: Array<Record<string, unknown>> = [];
  for (const node of ordered) transactions.push(await toTransactionBlock(network, node, options, where));
  return {
    data: transactions,
    hasNextPage: more,
    nextCursor: typeof next === 'string' && next !== '' ? next : cursor,
  };
}
