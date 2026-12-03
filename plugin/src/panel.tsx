// The team at a glance: a summary line, the bots by team with what each is on, and the last hour's bot-to-bot
// messages. Data comes from the worker (src/worker.ts), which asks Agent Run Inspector.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  IconButton,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  set,
  shell,
  Skeleton,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { Team, TeamState } from './protocol'
import { MIN_ARI, summary } from './text'

export const MAIL_SHOWN = 8

const state = atom<TeamState>({ status: 'loading', team: null })
const allMail = atom(false)

/** Opens ARI in the browser, signed in: Home, or the bot's Work card. Nothing shows when it fails. */
async function openAri(bot?: string): Promise<void> {
  try {
    const { url } = await plugin.request('ari.openUrl', bot ? { bot } : {})
    if (url) await shell.openExternal(url)
  } catch {
    // ponytail: a refused or failed open stays silent (the design says so)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('team.changed', (s) => set(state, s)))
  void plugin.request('team.get').then((s) => set(state, s), () => {})
  // While this panel is open the worker asks ARI every 15 s: keep one watch request open
  void (async () => {
    while (!ctx.signal.aborted) {
      let pause = 1_000
      try {
        await plugin.request('team.watch', undefined, { signal: ctx.signal, timeoutMs: 110_000 })
      } catch {
        pause = 5_000 // the worker is restarting
      }
      if (!ctx.signal.aborted) await new Promise((r) => setTimeout(r, pause))
    }
  })()
}

function Bots({ team, stale }: { team: Team; stale: boolean }) {
  const teams = new Map<string, Team['bots']>()
  for (const b of team.bots) teams.set(b.team, [...(teams.get(b.team) ?? []), b])
  const order = [...teams].sort((a, b) => b[1].length - a[1].length)
  const list = (bots: Team['bots'], label?: string) => (
    <List label={label}>
      {bots.map((b) => (
        <ListItem
          key={b.name}
          title={b.name}
          description={b.line}
          icon={b.running ? 'activity' : 'bot'}
          disabled={stale}
          onPress={() => openAri(b.name)}
        >
          {b.items.needsYou ? <Badge tone="accent">Needs you</Badge> : null}
        </ListItem>
      ))}
    </List>
  )
  return (
    <Stack gap="sm">
      {order.map(([name, bots], i) =>
        i === 0 ? (
          list(bots, name)
        ) : (
          <Collapsible key={name} title={`${name} · ${bots.length} ${bots.length === 1 ? 'bot' : 'bots'}`}>
            {list(bots)}
          </Collapsible>
        )
      )}
    </Stack>
  )
}

function Mail({ team, stale }: { team: Team; stale: boolean }) {
  if (!team.mail.length) return <EmptyState icon="activity" title="No bot-to-bot messages in the last hour" />
  const shown = read(allMail) ? team.mail : team.mail.slice(0, MAIL_SHOWN)
  return (
    <Stack gap="xs">
      <List label="Last hour">
        {shown.map((m) => (
          <ListItem
            key={`${m.at}-${m.from}-${m.to}`}
            title={`${m.from} → ${m.to}`}
            description={[...(m.pending ? ['○ waiting'] : []), m.kind, m.subject].join(' · ')}
            disabled={stale}
          >
            <Text muted size="xs">
              <RelativeTime at={m.at} />
            </Text>
          </ListItem>
        ))}
      </List>
      {shown.length < team.mail.length ? (
        <Button variant="ghost" size="sm" onPress={() => set(allMail, true)}>
          {`Show all ${team.mail.length}`}
        </Button>
      ) : null}
    </Stack>
  )
}

function Problem({ s }: { s: TeamState }) {
  switch (s.status) {
    case 'off':
      return (
        <Callout tone="neutral" icon="info" title="Agent Run Inspector isn't running">
          {s.team ? (
            <Text muted size="sm">
              Last data <RelativeTime at={s.team.at} />
            </Text>
          ) : null}
        </Callout>
      )
    case 'signin':
      return (
        <Callout tone="warning" icon="warning" title="Can't sign in to Agent Run Inspector">
          <Text muted size="sm">
            Its token changed. Run ari service install again, then wait a few seconds.
          </Text>
        </Callout>
      )
    case 'update': // neutral, not accent: nothing is wrong, it is only old
      return (
        <Box border background="muted" radius="md" padding="sm" direction="column" gap="xs">
          <Text weight="medium">{`Update Agent Run Inspector to ${MIN_ARI}+`}</Text>
          <Text muted size="sm">
            {`Team view needs ${MIN_ARI}${s.ariVersion ? ` · you have ${s.ariVersion}` : ''}`}
          </Text>
        </Box>
      )
    default:
      return null
  }
}

export default function Panel() {
  const s = read(state)
  if (s.status === 'missing')
    return (
      <EmptyState
        icon="plug"
        title="Agent Run Inspector isn't installed"
        description="Install it (npm i -g agent-run-inspector), then run: ari service install"
      />
    )
  if (!s.team) return s.status === 'loading' ? <Skeleton lines={4} label="Loading the team" /> : <Problem s={s} />
  const stale = s.status !== 'ok'
  return (
    <Stack gap="md">
      <Problem s={s} />
      <Row justify="between" align="center">
        <Text weight="medium">{stale ? `Last known: ${summary(s.team.counts)}` : summary(s.team.counts)}</Text>
        <Row gap="xs" align="center">
          <Text muted size="xs">
            updated <RelativeTime at={s.team.at} />
          </Text>
          <IconButton icon="open-external" label="Open Agent Run Inspector" variant="ghost" size="sm" onPress={() => openAri()} />
        </Row>
      </Row>
      <Bots team={s.team} stale={stale} />
      <Mail team={s.team} stale={stale} />
    </Stack>
  )
}
