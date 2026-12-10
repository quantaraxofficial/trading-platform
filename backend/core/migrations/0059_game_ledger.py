from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0058_game_member_live')]

    operations = [
        migrations.AddField(model_name='gamemember', name='ledger', field=models.JSONField(blank=True, default=list)),
        migrations.AddField(model_name='gamemember', name='verified_bar', field=models.BigIntegerField(blank=True, null=True)),
    ]
