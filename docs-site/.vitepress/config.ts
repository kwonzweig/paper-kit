import { defineConfig } from 'vitepress'

const userGuide = [
  { text: 'Start here', items: [
    { text: 'Introduction', link: '/' },
    { text: 'Setup', link: '/setup' }
  ] },
  { text: 'Agent accounts', items: [
    { text: 'Codex', link: '/vendors/codex', items: [
      { text: 'Codex subscription', link: '/vendors/codex-subscription' },
      { text: 'Codex API', link: '/vendors/codex-api' }
    ] },
    { text: 'Claude Code', link: '/vendors/claude-code', items: [
      { text: 'Claude Code subscription', link: '/vendors/claude-code-subscription' },
      { text: 'Claude Code API', link: '/vendors/claude-code-api' }
    ] }
  ] },
  { text: 'Company', items: [
    { text: 'Paper Kit plugin', link: '/plugin' },
    { text: 'Routines', link: '/routines/', items: [
      { text: 'Daily upkeep', link: '/routines/daily-upkeep' },
      { text: 'Disk cleanup', link: '/routines/disk-cleanup' }
    ] },
    { text: 'How agents use the host', link: '/agents-on-the-host' },
    { text: 'Manage an existing company', link: '/manage-existing-company' }
  ] }
]
const korean = {
  'Start here': '시작하기', Introduction: '소개', Setup: '설치', 'Agent accounts': 'Agent 계정',
  Company: '회사', 'Paper Kit plugin': 'Paper Kit plugin', 'Manage an existing company': '기존 회사 관리',
  'How agents use the host': 'Agent가 host를 쓰는 방식',
  'User guide': '사용 안내'
}
const localeLink = (link) => link === '/' ? '/ko/' : `/ko${link}`
const koNavigation = (items) => items.map((item) => ({
  ...item,
  ...(item.text ? { text: korean[item.text] || item.text } : {}),
  ...(item.link ? { link: localeLink(item.link) } : {}),
  ...(item.items ? { items: koNavigation(item.items) } : {})
}))
const mainNavigation = [{ text: 'User guide', link: '/' }]

export default defineConfig({
  title: 'Paper Kit',
  description: 'Set up your own local Paperclip company with a suggested CAO and AI Resources.',
  lang: 'en',
  locales: {
    root: { label: 'English', lang: 'en' },
    ko: {
      label: '한국어', lang: 'ko',
      themeConfig: {
        nav: koNavigation(mainNavigation),
        sidebar: { '/ko/': koNavigation(userGuide) },
        outline: { level: [2, 3], label: '이 페이지' },
        docFooter: { prev: '이전', next: '다음' },
        lastUpdated: { text: '마지막 수정' },
        returnToTopLabel: '맨 위로',
        sidebarMenuLabel: '메뉴',
        darkModeSwitchLabel: '화면 모드',
        langMenuLabel: '언어 바꾸기'
      }
    }
  },
  // A README.md in a docs folder is a note for editors, such as vendors/README.md, not a page.
  srcExclude: ['**/README.md'],
  base: process.env.DOCS_BASE || '/',
  cleanUrls: true,
  markdown: {
    config(md) {
      // GitHub uses the named anchor. VitePress puts the same ID on the heading for its outline.
      md.core.ruler.before('anchor', 'named_heading_anchor', ({ tokens }) => {
        for (let index = 0; index < tokens.length - 3; index += 1) {
          const [open, inline, close, heading] = tokens.slice(index, index + 4)
          if (open.type !== 'paragraph_open' || inline.type !== 'inline' || close.type !== 'paragraph_close' || heading.type !== 'heading_open') continue
          const name = inline.content.match(/^<a name="([a-z\d-]+)"><\/a>$/)?.[1]
          if (!name) continue
          heading.attrSet('id', name)
          tokens.splice(index, 3)
        }
      })
    }
  },
  // VitePress 1.6.4's prefetch observer reads SVGAnchorElement.pathname, which is undefined.
  // The diagrams are inline SVGs whose boxes link to their repositories.
  router: { prefetchLinks: false },
  lastUpdated: true,
  themeConfig: {
    nav: mainNavigation,
    i18nRouting: true,
    sidebar: { '/': userGuide },
    outline: { level: [2, 3], label: 'On this page' },
    docFooter: { prev: 'Previous', next: 'Next' },
    search: { provider: 'local', options: { locales: { ko: { translations: {
      button: { buttonText: '검색', buttonAriaLabel: '검색' },
      modal: {
        noResultsText: '검색 결과가 없습니다',
        resetButtonTitle: '검색어 지우기',
        backButtonTitle: '닫기',
        footer: { selectText: '선택', navigateText: '이동', closeText: '닫기' }
      }
    } } } } },
    socialLinks: [{ icon: 'github', link: 'https://github.com/kwonzweig/paper-kit' }]
  }
})
