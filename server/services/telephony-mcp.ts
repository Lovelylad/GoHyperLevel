import { bad } from '../core/http.js';
import type { Tool } from '../modules/mcp.js';

type Shape = Tool['inputSchema'];
const loc = { type: 'string', description: 'Financial Path Partners sub-account ID, required for agency connections.' };
const id = { type: 'string', maxLength: 64 };
const text = (maxLength: number) => ({ type: 'string', maxLength });
const limit = { type: 'integer', minimum: 1, maximum: 100 };
const schema = (properties: Shape, required: string[] = []) => ({
  type: 'object', additionalProperties: false, properties: { location_id: loc, ...properties }, required,
});
const readOnly = { readOnlyHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const location = (a: Shape) => typeof a.location_id === 'string' ? a.location_id : undefined;
const identifier = (value: unknown) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw bad('Invalid telephony identifier');
  return value;
};
const page = (value: unknown) => Number.isInteger(value) ? Math.max(1, Math.min(100, Number(value))) : 25;
const patch = (args: Shape, keys: string[]) =>
  Object.fromEntries(keys.filter(key => Object.hasOwn(args, key)).map(key => [key, args[key]]));

const sections = {
  native_phone: '/api/telephony/settings',
  browser_phone: '/api/phone/status',
  browser_configuration: '/api/phone/settings',
  caller_id: '/api/caller-ids',
  dialer: '/api/dialer/settings',
  ai_receptionist: '/api/voice-ai/settings',
  inbound_registry: '/api/telephony/registry',
} as const;

export const TELEPHONY_MCP_TOOLS: Tool[] = [
  {
    name: 'ghl_get_telephony_configuration', title: 'Telephony configuration',
    description: 'Read native telephony, browser phone, outbound caller ID, dialer policy, inbound registry or native AI receptionist configuration. Returns no usable credentials or browser tokens.',
    inputSchema: schema({ section: { type: 'string', enum: Object.keys(sections) } }, ['section']),
    annotations: readOnly,
    run: async (call, a) => {
      if (!Object.hasOwn(sections, a.section)) throw bad('Unknown telephony section');
      const section = a.section as keyof typeof sections;
      const data = await call.api('GET', sections[section], { location: location(a) });
      if (section === 'native_phone' || section === 'browser_configuration') {
        const { auth_token: _token, api_secret: _secret, ...safe } = data;
        return safe;
      }
      return data;
    },
  },
  {
    name: 'ghl_get_telephony_activity', title: 'Telephony activity',
    description: 'Read phone call history, AI receptionist history, dialer lists and items, or a live transfer’s status. Does not call anyone.',
    inputSchema: schema({ view: { type: 'string', enum: ['calls', 'ai_calls', 'dialer_lists', 'dialer_items', 'transfer_status'] },
      list_id: id, call_id: id, limit }, ['view']),
    annotations: readOnly, untrusted: true,
    run: (call, a) => {
      const loc = { location: location(a) };
      switch (a.view) {
        case 'calls': return call.api('GET', '/api/calls?limit=' + page(a.limit), loc);
        case 'ai_calls': return call.api('GET', '/api/voice-ai/calls?limit=' + page(a.limit), loc);
        case 'dialer_lists': return call.api('GET', '/api/dialer/lists', loc);
        case 'dialer_items': return call.api('GET', '/api/dialer/lists/' + identifier(a.list_id) + '/items?limit=' + page(a.limit), loc);
        case 'transfer_status': return call.api('GET', '/api/phone/calls/' + identifier(a.call_id) + '/transfer', loc);
        default: throw bad('Unknown telephony activity view');
      }
    },
  },
  {
    name: 'ghl_get_telephony_numbers', title: 'Twilio number integration',
    description: 'Inspect existing Twilio number ownership, the current voice webhook, and connection to the selected GoHyperLevel sub-account. Does not buy or reconnect numbers.',
    inputSchema: schema({}), annotations: readOnly,
    run: (call, a) => call.api('GET', '/api/telephony/numbers', { location: location(a) }),
  },
  {
    name: 'ghl_set_receptionist_content', title: 'Native AI receptionist content',
    description: 'Update the native receptionist greeting, persona or instructions. Leaves inbound routing, transfer numbers, calling limits and SMS settings in place.',
    inputSchema: schema({ greeting: text(500), persona: text(2000), instructions: text(6000), goodbye: text(300) }),
    annotations: write,
    run: (call, a) => call.api('PUT', '/api/voice-ai/settings', {
      location: location(a), body: patch(a, ['greeting', 'persona', 'instructions', 'goodbye']),
    }),
  },
  {
    name: 'ghl_create_telephony_dialer_list', title: 'Create a power dialer list',
    description: 'Save a power dialer list using explicit existing contact IDs. Creating the list does not place calls or override consent and calling hours.',
    inputSchema: schema({ name: text(120), contact_ids: { type: 'array', minItems: 1, maxItems: 200, items: id } }, ['name', 'contact_ids']),
    annotations: write,
    run: (call, a) => {
      if (!Array.isArray(a.contact_ids) || !a.contact_ids.length || a.contact_ids.length > 200) throw bad('Provide 1 to 200 contact IDs');
      return call.api('POST', '/api/dialer/lists', {
        location: location(a), body: { name: a.name, source: 'manual', contact_ids: a.contact_ids.map(identifier) },
      });
    },
  },
];
