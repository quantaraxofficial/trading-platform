from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('core', '0056_feed_outage')]

    operations = [
        migrations.CreateModel(
            name='TradingGame',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('token', models.CharField(max_length=32, unique=True)),
                ('name', models.CharField(max_length=120)),
                ('symbol', models.CharField(max_length=40)),
                ('interval', models.CharField(max_length=20)),
                ('interval_label', models.CharField(blank=True, default='', max_length=20)),
                ('start_time', models.BigIntegerField()),
                ('end_time', models.BigIntegerField(blank=True, null=True)),
                ('duration_minutes', models.PositiveIntegerField(blank=True, null=True)),
                ('starting_balance', models.FloatField(default=10000)),
                ('mode', models.CharField(choices=[('individual', 'Individual'), ('team', 'Teams')], default='individual', max_length=12)),
                ('team_scoring', models.CharField(default='average', max_length=10)),
                ('scoring', models.CharField(default='net_pnl', max_length=20)),
                ('tiebreak', models.CharField(default='max_drawdown', max_length=20)),
                ('min_trades', models.PositiveIntegerField(default=0)),
                ('max_trades', models.PositiveIntegerField(blank=True, null=True)),
                ('max_qty', models.FloatField(blank=True, null=True)),
                ('require_sl', models.BooleanField(default=False)),
                ('hide_ranks', models.BooleanField(default=False)),
                ('late_join', models.BooleanField(default=True)),
                ('link_access', models.CharField(choices=[('restricted', 'Only people added'), ('join', 'Anyone with the link can join as a player')], default='join', max_length=12)),
                ('status', models.CharField(choices=[('lobby', 'Waiting to start'), ('running', 'Running'), ('finished', 'Finished')], default='lobby', max_length=10)),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('ends_at', models.DateTimeField(blank=True, null=True)),
                ('finished_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='owned_games', to='core.traderprofile')),
            ],
            options={'ordering': ['-created_at']},
        ),
        migrations.CreateModel(
            name='GameMember',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('role', models.CharField(choices=[('owner', 'Owner'), ('controller', 'Controller'), ('player', 'Player'), ('spectator', 'Spectator')], default='player', max_length=12)),
                ('plays', models.BooleanField(default=False)),
                ('team', models.CharField(blank=True, default='', max_length=40)),
                ('can_start', models.BooleanField(default=False)),
                ('can_invite', models.BooleanField(default=False)),
                ('can_remove', models.BooleanField(default=False)),
                ('can_settings', models.BooleanField(default=False)),
                ('can_teams', models.BooleanField(default=False)),
                ('stats', models.JSONField(blank=True, default=dict)),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('done', models.BooleanField(default=False)),
                ('disqualified', models.CharField(blank=True, default='', max_length=200)),
                ('joined_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('game', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='members', to='core.tradinggame')),
                ('profile', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='games', to='core.traderprofile')),
            ],
            options={'unique_together': {('game', 'profile')}},
        ),
    ]
