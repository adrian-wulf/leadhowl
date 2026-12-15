// Shared test fixtures. Not a test file: the server suite imports it too.

/** A Facebook group page the way the public reader sees it: group info plus the posts as embedded JSON. */
export function groupHtml({ name = 'Example Group & Friends', privacy = 'Public group', groupId = '999', posts = [] } = {}) {
  const story = (p) => ({
    post_id: p.id, comet_sections: { content: { story: { message: { text: p.text }, actors: [{ name: p.author, url: 'https://www.facebook.com/' + p.author }] } } },
    creation_time: p.ts, to: { id: p.groupId ?? groupId }, url: `https://www.facebook.com/groups/${p.groupId ?? groupId}/posts/${p.id}/`,
  });
  const data = { require: [['ScheduledServerJS', 'handle', null, [{ __bbox: { result: { data: { node: { group_feed: { edges: posts.map((p) => ({ node: story(p) })) } } } } } }]]] };
  return `<!doctype html><html><head><title>${name} | Facebook</title><meta property="og:title" content="${name.replace(/&/g, '&amp;')}" /></head>
<body><span>${privacy}</span><script>window.x=1</script><script type="application/json" data-sjs>${JSON.stringify({ groupID: groupId })}</script>
<script type="application/json" data-sjs>${JSON.stringify(data)}</script></body></html>`;
}
