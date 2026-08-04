import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { CredentialsDto } from './auth.dto';

// Used when the email doesn't exist so login timing doesn't reveal registered accounts
const DUMMY_HASH = bcrypt.hashSync('timing-safe-placeholder', 12);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register({ email, password }: CredentialsDto) {
    const normalized = email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email: normalized } });
    if (existing) throw new ConflictException('Email already registered');

    const user = await this.prisma.user.create({
      data: { email: normalized, passwordHash: await bcrypt.hash(password, 12) },
    });
    return this.issueToken(user.id, user.email);
  }

  async login({ email, password }: CredentialsDto) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw new UnauthorizedException('Invalid email or password');
    return this.issueToken(user.id, user.email);
  }

  private async issueToken(id: string, email: string) {
    return { accessToken: await this.jwt.signAsync({ sub: id, email }), user: { id, email } };
  }
}
