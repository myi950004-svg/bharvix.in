import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { enquiries, managedWebsites, svgProjects, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  try {
    const now = new Date();
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
          updatedAt: now,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listPublicActiveWebsites() {
  try {
    return await db
      .select({
        id: managedWebsites.id,
        name: managedWebsites.name,
        url: managedWebsites.url,
        description: managedWebsites.description,
        category: managedWebsites.category,
        status: managedWebsites.status,
        createdAt: managedWebsites.createdAt,
      })
      .from(managedWebsites)
      .where(eq(managedWebsites.status, 'active'))
      .orderBy(desc(managedWebsites.createdAt))
      .limit(50);
  } catch (error) {
    console.error('Failed to list active websites:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listWebsitesForUid(uid: string) {
  try {
    return await db
      .select({
        id: managedWebsites.id,
        name: managedWebsites.name,
        url: managedWebsites.url,
        description: managedWebsites.description,
        category: managedWebsites.category,
        status: managedWebsites.status,
        createdAt: managedWebsites.createdAt,
        updatedAt: managedWebsites.updatedAt,
      })
      .from(managedWebsites)
      .innerJoin(users, eq(managedWebsites.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(managedWebsites.createdAt))
      .limit(50);
  } catch (error) {
    console.error('Failed to list user websites:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createWebsite(
  userId: number,
  input: { name: string; url: string; description: string; category: string; status: string },
) {
  try {
    const [row] = await db
      .insert(managedWebsites)
      .values({
        userId,
        name: input.name,
        url: input.url,
        description: input.description,
        category: input.category,
        status: input.status,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Failed to create website:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateWebsiteForUser(
  userId: number,
  id: number,
  input: Partial<{ name: string; url: string; description: string; category: string; status: string }>,
) {
  try {
    const [row] = await db
      .update(managedWebsites)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(managedWebsites.id, id), eq(managedWebsites.userId, userId)))
      .returning();
    return row ?? null;
  } catch (error) {
    console.error('Failed to update website:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteWebsiteForUser(userId: number, id: number) {
  try {
    const [row] = await db
      .delete(managedWebsites)
      .where(and(eq(managedWebsites.id, id), eq(managedWebsites.userId, userId)))
      .returning({ id: managedWebsites.id });
    return row ?? null;
  } catch (error) {
    console.error('Failed to delete website:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listEnquiriesForUid(uid: string) {
  try {
    return await db
      .select({
        id: enquiries.id,
        subject: enquiries.subject,
        message: enquiries.message,
        category: enquiries.category,
        status: enquiries.status,
        createdAt: enquiries.createdAt,
      })
      .from(enquiries)
      .innerJoin(users, eq(enquiries.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(enquiries.createdAt))
      .limit(50);
  } catch (error) {
    console.error('Failed to list enquiries:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function createEnquiry(
  userId: number,
  input: { subject: string; message: string; category: string },
) {
  try {
    const [row] = await db
      .insert(enquiries)
      .values({
        userId,
        subject: input.subject,
        message: input.message,
        category: input.category,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Failed to create enquiry:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteEnquiryForUser(userId: number, id: number) {
  try {
    const [row] = await db
      .delete(enquiries)
      .where(and(eq(enquiries.id, id), eq(enquiries.userId, userId)))
      .returning({ id: enquiries.id });
    return row ?? null;
  } catch (error) {
    console.error('Failed to delete enquiry:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listSvgProjectsForUid(uid: string) {
  try {
    return await db
      .select({
        id: svgProjects.id,
        title: svgProjects.title,
        prompt: svgProjects.prompt,
        svgContent: svgProjects.svgContent,
        createdAt: svgProjects.createdAt,
      })
      .from(svgProjects)
      .innerJoin(users, eq(svgProjects.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(svgProjects.createdAt))
      .limit(20);
  } catch (error) {
    console.error('Failed to list SVG projects:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function saveSvgProject(
  userId: number,
  input: { title: string; prompt: string; svgContent: string },
) {
  try {
    const [row] = await db
      .insert(svgProjects)
      .values({
        userId,
        title: input.title,
        prompt: input.prompt,
        svgContent: input.svgContent,
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Failed to save SVG project:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function deleteSvgProjectForUser(userId: number, id: number) {
  try {
    const [row] = await db
      .delete(svgProjects)
      .where(and(eq(svgProjects.id, id), eq(svgProjects.userId, userId)))
      .returning({ id: svgProjects.id });
    return row ?? null;
  } catch (error) {
    console.error('Failed to delete SVG project:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
