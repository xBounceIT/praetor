-- Expand only roles already allowed to read the catalog. Keep subsequent revocations.
INSERT INTO role_permissions(role_id, permission)
SELECT reader.role_id, 'catalog.internal_listing.' || mapping.action
FROM role_permissions reader
JOIN role_permissions existing ON existing.role_id = reader.role_id
JOIN (VALUES ('view', 'view_packages'), ('create', 'add_package'),
             ('update', 'edit_package'), ('delete', 'remove_package')) mapping(verb, action)
  ON existing.permission = 'catalog.internal_listing.' || mapping.verb
WHERE reader.permission = 'catalog.internal_listing.view'
ON CONFLICT DO NOTHING;
