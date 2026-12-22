import * as webpush from 'web-push'
import type { SupabaseClient } from '@supabase/supabase-js'

type StoredSubscription = {
  endpoint: string
  p256dh: string
  auth: string
}

export type PushMessage = {
  title: string
  body: string
  url: string
}

export function getPushConfiguration() {
  const publicKey = process.env.WEB_PUSH_PUBLIC_KEY
  const privateKey = process.env.WEB_PUSH_PRIVATE_KEY
  const contact = process.env.WEB_PUSH_CONTACT
  return publicKey && privateKey && contact ? { publicKey, privateKey, contact } : null
}

function configurePush() {
  const config = getPushConfiguration()
  if (!config) {
    throw new Error('Set WEB_PUSH_PUBLIC_KEY, WEB_PUSH_PRIVATE_KEY, and WEB_PUSH_CONTACT to enable push notifications.')
  }
  webpush.setVapidDetails(config.contact, config.publicKey, config.privateKey)
}

export async function sendWorkspacePush(
  admin: SupabaseClient,
  workspaceId: string,
  message: PushMessage,
) {
  const { data: subscriptions, error } = await admin
    .from('workspace_push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('workspace_id', workspaceId)
  if (error) throw new Error(`Could not load push subscriptions: ${error.message}`)
  if (!subscriptions?.length) return 0
  configurePush()

  const failures: string[] = []
  let delivered = 0
  await Promise.all((subscriptions ?? []).map(async (subscription: StoredSubscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, JSON.stringify(message))
      delivered += 1
    } catch (error) {
      const statusCode = typeof error === 'object' && error !== null && 'statusCode' in error
        ? Number(error.statusCode)
        : undefined
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await admin.from('workspace_push_subscriptions')
          .delete().eq('workspace_id', workspaceId).eq('endpoint', subscription.endpoint)
        if (deleteError) failures.push(`Could not remove expired subscription: ${deleteError.message}`)
      } else {
        failures.push(error instanceof Error ? error.message : 'Unknown push delivery error.')
      }
    }
  }))

  if (failures.length) {
    throw new Error(`Push delivery failed for ${failures.length} subscription(s): ${failures.join('; ')}`)
  }
  return delivered
}
