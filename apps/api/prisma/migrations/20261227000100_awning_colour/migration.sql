-- The colour of a stall's awning. Empty for a stall that hasn't chosen one: the site then picks one from its web address.
CREATE TYPE "AwningColor" AS ENUM ('GREEN', 'TOMATO', 'COBALT', 'MARIGOLD', 'SKY');
ALTER TABLE "stores" ADD COLUMN "awningColor" "AwningColor";
