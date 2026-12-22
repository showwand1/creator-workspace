self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data ? event.data.json() : {}
  } catch {
    message = { title: 'Veode', body: event.data ? event.data.text() : '' }
  }

  event.waitUntil(self.registration.showNotification(message.title || 'Veode', {
    body: message.body || '',
    data: { url: message.url || '/' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => client.url === target)
    if (existing) return existing.focus()
    return self.clients.openWindow(target)
  }))
})
