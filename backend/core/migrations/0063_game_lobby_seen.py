from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('core', '0062_game_team_rooms')]
    operations = [migrations.AddField(model_name='gamemember', name='lobby_seen', field=models.DateTimeField(blank=True, null=True))]
