import { defineModule } from '../../core/module';
export default defineModule({
  id: 'checklist',
  version: '1.0.0',
  title: 'Daily Checklist',
  description: 'Daily and shift task checklists.',
  category: 'Operations',
  icon: 'mdi-clipboard-check-outline',
  color: 'blue',
  availability: 'available',
  access: 'module-grants',
  permissions: ['checklist:read', 'checklist:write', 'checklist:manage'],
  publishes: [],
  subscribes: [],
});
