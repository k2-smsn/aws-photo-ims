-- Lets the application user recreate the test databases: `photo_ims_test` for `npm test`, and `photo_ims_e2e` and
-- `photo_ims_e2e_demo` for the browser tests. `npm run db:reset` and both test runs drop and create them.
GRANT ALL ON `photo_ims_test`.* TO 'photo_ims'@'%';
GRANT ALL ON `photo_ims_e2e`.* TO 'photo_ims'@'%';
GRANT ALL ON `photo_ims_e2e_demo`.* TO 'photo_ims'@'%';
