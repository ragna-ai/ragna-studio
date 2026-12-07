import { useGetMcpSettings } from '~/features/mcp/composables/useMcpApi';
import { useGetOrganization } from '~/features/organization/composables/useOrganizationApi';
import { isOwnerOrAdmin } from '~/features/organization/lib/roles';

export interface SettingsNavItem {
  id: string;
  path: string;
  icon: `hugeicons:${string}`;
  label: string;
  exact: boolean;
}

export interface SettingsNavGroup {
  id: string;
  label: string;
  items: SettingsNavItem[];
}

export function useSettingsNavItems() {
  const { t } = useI18n();
  const { data: organization } = useGetOrganization();
  const { data: mcpSettings } = useGetMcpSettings();

  const canManageOrganization = computed(() =>
    isOwnerOrAdmin(organization.value?.role ?? ''),
  );
  const isMcpAvailable = computed(() => mcpSettings.value !== undefined);

  function item(
    id: string,
    path: string,
    icon: `hugeicons:${string}`,
    exact = false,
  ): SettingsNavItem {
    return { id, path, icon, label: t(`settings.nav.${id}`), exact };
  }

  const navGroups = computed<SettingsNavGroup[]>(() => {
    const organizationItems = [
      item('general', '/settings/organization', 'hugeicons:building-03', true),
      item('members', '/settings/organization/members', 'hugeicons:user-group'),
    ];
    if (canManageOrganization.value) {
      organizationItems.push(
        item(
          'workspaces',
          '/settings/organization/workspaces',
          'hugeicons:grid-view',
        ),
        item('usage', '/settings/organization/usage', 'hugeicons:wallet-01'),
      );
    }

    const integrationItems = [
      item('connections', '/settings/connections', 'hugeicons:connect'),
    ];
    if (isMcpAvailable.value) {
      integrationItems.push(item('mcp', '/settings/mcp', 'hugeicons:plug-01'));
    }

    const emailItems = [
      item('general', '/settings/mail', 'hugeicons:mail-01', true),
      item('categories', '/settings/mail/categories', 'hugeicons:tag-01'),
      item('senders', '/settings/mail/senders', 'hugeicons:user-group'),
    ];

    return [
      {
        id: 'account',
        label: t('settings.groups.account'),
        items: [
          item('profile', '/settings/profile', 'hugeicons:user'),
          item('language', '/settings/language', 'hugeicons:translate'),
          item('credits', '/settings/credits', 'hugeicons:coins-01'),
        ],
      },
      {
        id: 'signIn',
        label: t('settings.groups.signIn'),
        items: [
          item(
            'passkeys',
            '/settings/sign-in/passkeys',
            'hugeicons:fingerprint-scan',
          ),
        ],
      },
      {
        id: 'organization',
        label: t('settings.groups.organization'),
        items: organizationItems,
      },
      {
        id: 'email',
        label: t('settings.groups.email'),
        items: emailItems,
      },
      {
        id: 'integrations',
        label: t('settings.groups.integrations'),
        items: integrationItems,
      },
    ];
  });

  return { navGroups };
}
