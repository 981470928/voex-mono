import { defineAsyncComponent, defineComponent, h, type AsyncComponentLoader } from 'vue';
import DocumentRouteState from '@/components/files/DocumentRouteState.vue';
import { createRouter, createWebHistory, type NavigationGuard } from 'vue-router';
import {
  authenticated,
  accessExpiresAt,
  authUser,
  sessionExpired,
  sessionInitialized,
} from '@/service/auth-session';
import { refreshSession } from '@/service/api/https';
import { isElectron, isMobile } from '@/utils/platform';
import { safeReturnPath } from '@/utils/auth';

const base = import.meta.env.BASE_URL;

// Resolve the route immediately; load the document view inside the committed route.
function documentRoute(loader: AsyncComponentLoader) {
  const view = defineAsyncComponent({
    loader,
    delay: 0,
    loadingComponent: DocumentRouteState,
    errorComponent: DocumentRouteState,
  });
  return defineComponent({
    name: 'DocumentRoute',
    setup: () => () => h(view),
  });
}

const router = createRouter({
  history: createWebHistory(base),
  routes: [
    {
      path: '/login',
      name: 'login',
      meta: { anonymous: true },
      component: () => import('@/views/auth/LoginPage.vue'),
    },
    {
      path: '/register',
      name: 'register',
      meta: { anonymous: true },
      component: () => import('@/views/auth/RegisterPage.vue'),
    },
    { path: '/join', name: 'join', component: () => import('@/views/team/JoinTeamPage.vue') },
    {
      path: '/share',
      name: 'share',
      meta: { public: true },
      component: () => import('@/views/share/SharedFilePage.vue'),
    },
    {
      path: '/',
      redirect: '/home/recent',
    },
    {
      path: '/home',
      name: 'home',
      component: () => import('@/views/home/Home.vue'),
      children: [
        {
          path: '',
          redirect: { name: 'recent' },
        },
        {
          path: 'profile',
          name: 'profile',
          component: () => import('@/views/auth/ProfilePage.vue'),
        },
        { path: 'teams', name: 'teams', component: () => import('@/views/team/TeamPage.vue') },
        {
          path: 'notifications',
          name: 'inbox',
          component: () => import('@/views/home/InboxPage.vue'),
        },
        { path: 'trash', name: 'trash', component: () => import('@/views/home/TrashPage.vue') },
        ...(isMobile
          ? [
              {
                path: 'projects',
                name: 'mobile-projects',
                component: () => import('@/views/home/MobileProjectsPage.vue'),
              },
            ]
          : []),
        {
          path: 'project/:projectId/:folderId?',
          name: 'project',
          component: () => import('@/views/home/ProjectPage.vue'),
        },
        {
          path: 'recent',
          name: 'recent',
          component: () => import('@/views/home/RecentPage.vue'),
        },
        {
          path: 'search',
          name: 'search',
          component: () => import('@/views/home/SearchPage.vue'),
        },
      ],
    },
    {
      path: '/recent/:file_key',
      name: 'recent-file',
      component: documentRoute(() => import('@/views/share/SharedFilePage.vue')),
    },
    {
      path: '/edit/:file_key',
      name: 'edit',
      component: documentRoute(() => import('@/views/edit/EditPage.vue')),
    },
    { path: '/:pathMatch(.*)*', redirect: '/home/recent' },
  ],
});

router.beforeEach(async (to, from) => {
  if (isMobile && (to.name === 'teams' || to.name === 'inbox' || to.name === 'trash')) {
    return { name: 'recent', query: { team_key: to.query.team_key }, replace: true };
  }
  // Resolve old share editor URLs once, then use the account's document permissions.
  // 仅解析一次旧分享编辑器 URL，之后使用账号的文档权限。
  if (to.name === 'edit' && to.query.access === 'share' && to.hash) {
    return { name: 'share', hash: to.hash, replace: true };
  }
  if (to.name === 'edit' && (to.query.access === 'share' || to.query.access === 'recent')) {
    return { name: 'edit', params: to.params, replace: true };
  }
  if (
    to.meta.anonymous &&
    from.meta.anonymous &&
    from.hash &&
    !to.hash &&
    (to.query.return === '/join' || to.query.return === '/share')
  ) {
    return { path: to.path, query: to.query, hash: from.hash, replace: true };
  }
  // Invitation and share credentials stay in fragments throughout authentication.
  // 整个认证过程中，邀请和分享凭据始终保留在 URL fragment 中。
  if (
    (to.name === 'join' || (to.name === 'share' && from.query.return === '/share')) &&
    !to.hash &&
    from.meta.anonymous &&
    from.hash
  ) {
    return { name: to.name, hash: from.hash, replace: true };
  }
  if (to.meta.public) return true;
  // 已登录工作台先显示文件页，正文请求仍由 HTTP 拦截器等待续期和鉴权。
  if (
    sessionInitialized.value &&
    authenticated.value &&
    (to.name === 'edit' || to.name === 'recent-file') &&
    from.matched.some((record) => record.name === 'home')
  )
    return true;
  if (
    !sessionInitialized.value ||
    (authenticated.value && accessExpiresAt.value < Date.now() + 30000)
  ) {
    try {
      await refreshSession();
    } catch {
      /* The login form remains available while offline. / 离线时登录表单仍可使用。 */
    }
  }
  if (to.meta.anonymous) {
    if (!authenticated.value) return true;
    const destination = safeReturnPath(to.query.return);
    return (destination === '/join' || destination === '/share') && to.hash
      ? { path: destination, hash: to.hash }
      : destination;
  }
  if (authenticated.value) return true;
  // Re-authenticate over the existing screen so unsaved document contents stay mounted.
  // 在现有界面上重新认证，确保未保存的文档内容保持挂载。
  if (authUser.value && sessionExpired.value) return false;
  return {
    name: 'login',
    query: { return: to.name === 'join' ? '/join' : to.fullPath },
    hash: to.name === 'join' ? to.hash : undefined,
    replace: true,
  };
});

const openDocument: NavigationGuard = (to, from) => {
  if (!isElectron) return;
  const fromFile = from.name === 'edit' || from.name === 'recent-file';
  const toFile = to.name === 'edit' || to.name === 'recent-file';
  if (!toFile) return !fromFile;
  if (fromFile && from.params.file_key === to.params.file_key) return;
  if (!fromFile && !from.matched.some((record) => record.name === 'home')) return;

  const href = router.resolve(to.fullPath).href;
  if (window.voexTabs) window.voexTabs.openDocument(href);
  else window.open(href, '_blank', 'noopener');
  return false;
};

router.beforeEach(openDocument);

export default router;
