// Приймає замовлення і надсилає його в Telegram; решту запитів віддає як файли сайту
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/order") return env.ASSETS.fetch(request);
    if (request.method !== "POST") return Response.json({ ok: false }, { status: 405 });
    const d = await request.json().catch(() => null);
    const order = typeof d?.order === "string" ? d.order.trim() : "";
    if (!order || order.length > 4000 || d.website) return Response.json({ ok: false }, { status: 400 });
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.CHAT_ID, text: "Нове замовлення\n\n" + order }),
    });
    return Response.json({ ok: r.ok }, { status: r.ok ? 200 : 502 });
  },
};
