-- Lets the application user recreate the test database, which `npm run db:reset` and the test run both do.
GRANT ALL ON `photo_ims_test`.* TO 'photo_ims'@'%';
