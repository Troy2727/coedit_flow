import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';

const ROLES: { value: UserType; label: string }[] = [
  { value: 'viewer', label: 'can view' },
  { value: 'commenter', label: 'can comment' },
  { value: 'editor', label: 'can edit' },
];

// Not a role: picking it asks to hand the document over, and the role shown stays as it was
const MAKE_OWNER = 'make-owner';

/**
 * "can view" / "can comment" / "can edit" picker; `onClickHandler` fires after the choice is applied.
 * With `onMakeOwner`, the menu also offers "Make owner".
 */
export default function UserTypeSelector({ userType, setUserType, onClickHandler, onMakeOwner }: UserTypeSelectorParams) {
  const choose = (value: string) => {
    if (value === MAKE_OWNER) return onMakeOwner?.();
    const role = value as UserType;
    setUserType(role);
    onClickHandler?.(role);
  };

  return (
    <Select value={userType} onValueChange={choose}>
      <SelectTrigger className="shad-select" aria-label="Access level">
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="border-none bg-dark-200">
        {ROLES.map((role) => (
          <SelectItem key={role.value} value={role.value} className="shad-select-item">
            {role.label}
          </SelectItem>
        ))}
        {onMakeOwner && (
          <>
            <SelectSeparator className="bg-dark-400" />
            <SelectItem value={MAKE_OWNER} className="shad-select-item">
              Make owner
            </SelectItem>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
