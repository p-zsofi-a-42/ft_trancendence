// services/user/server/utils/redis.ts
import { createClient } from 'redis'

export const redisPub = createClient({ url: process.env.REDIS_URL })
export const redisPubReady = redisPub.connect()

async function publishUserChanged(channel: string, userIds: number[]) {
  try {
    await redisPubReady
    await Promise.all(userIds.map(id => redisPub.publish(`${channel}:${id}`, '{}')))
  } catch (err) {
    console.error(`Failed to publish ${channel}`, err)
  }
}

export function publishFriendsChanged(...userIds: number[]) {
  return publishUserChanged('friends:changed', userIds)
}

export function publishChatsChanged(...userIds: number[]) {
  return publishUserChanged('chats:changed', userIds)
}