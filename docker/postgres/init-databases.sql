SELECT 'CREATE DATABASE seatcue_dev'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'seatcue_dev')\gexec

SELECT 'CREATE DATABASE seatcue_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'seatcue_test')\gexec
